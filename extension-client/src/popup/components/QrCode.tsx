import type React from "react";
import { useMemo } from "react";

/**
 * Pure TypeScript ISO/IEC 18004 Byte-mode QR Code generator (ECC Level H — 30% recovery).
 * Supports Version 3-H (29x29) through Version 6-H (41x41), covering every Solana
 * Base58 address offline with a clean central quiet-zone for the Velti cutout V.
 */

interface RsBlockGroup {
  readonly count: number;
  readonly dataCodewords: number;
  readonly ecCodewords: number;
}

interface QrVersionSpecH {
  readonly version: number;
  readonly size: number;
  readonly totalDataCodewords: number;
  readonly groups: readonly RsBlockGroup[];
  readonly alignment: readonly number[];
}

// ISO/IEC 18004 Table 9 — ECC Level H (30% error recovery)
const VERSIONS_H: readonly QrVersionSpecH[] = [
  {
    version: 3,
    size: 29,
    totalDataCodewords: 26,
    groups: [{ count: 2, dataCodewords: 13, ecCodewords: 22 }],
    alignment: [6, 22],
  },
  {
    version: 4,
    size: 33,
    totalDataCodewords: 36,
    groups: [{ count: 4, dataCodewords: 9, ecCodewords: 16 }],
    alignment: [6, 26],
  },
  {
    version: 5,
    size: 37,
    totalDataCodewords: 46,
    groups: [
      { count: 2, dataCodewords: 11, ecCodewords: 22 },
      { count: 2, dataCodewords: 12, ecCodewords: 22 },
    ],
    alignment: [6, 30],
  },
  {
    version: 6,
    size: 41,
    totalDataCodewords: 60,
    groups: [{ count: 4, dataCodewords: 15, ecCodewords: 28 }],
    alignment: [6, 34],
  },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j += 1) {
      const coeff = poly[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ coeff;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(coeff, root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = (data[i] ?? 0) ^ (rem[0] ?? 0);
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j += 1) {
      rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1] ?? 0, factor);
    }
  }
  return rem;
}

function bchFormatBits(ecLevelBits: number, mask: number): number {
  const data = (ecLevelBits << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function encodeDataCodewords(
  bytes: Uint8Array,
  dataCodewords: number,
): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };
  // Byte mode indicator (0100) + 8-bit character count (V1..V9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }
  const maxBits = dataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length && idx < dataCodewords; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) {
      byte = (byte << 1) | (bits[i + j] ?? 0);
    }
    out[idx] = byte;
    idx += 1;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (idx < dataCodewords) {
    out[idx] = padBytes[padIdx % 2] ?? 0xec;
    idx += 1;
    padIdx += 1;
  }
  return out;
}

function interleaveBlocks(
  rawData: Uint8Array,
  groups: readonly RsBlockGroup[],
): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (const g of groups) {
    for (let b = 0; b < g.count; b += 1) {
      const slice = rawData.slice(offset, offset + g.dataCodewords);
      offset += g.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEcc(slice, g.ecCodewords));
    }
  }

  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const maxEcLen = Math.max(...ecBlocks.map((b) => b.length));
  const totalLen =
    dataBlocks.reduce((s, b) => s + b.length, 0) +
    ecBlocks.reduce((s, b) => s + b.length, 0);

  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        out[cursor] = block[i] ?? 0;
        cursor += 1;
      }
    }
  }
  for (let i = 0; i < maxEcLen; i += 1) {
    for (const block of ecBlocks) {
      if (i < block.length) {
        out[cursor] = block[i] ?? 0;
        cursor += 1;
      }
    }
  }
  return out;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules: Uint8Array, size: number): number {
  let score = 0;
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r * size] ?? 0;
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      const v = modules[r * size + c] ?? 0;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[c] ?? 0;
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      const v = modules[r * size + c] ?? 0;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r * size + c] ?? 0;
      if (
        v === (modules[r * size + c + 1] ?? 0) &&
        v === (modules[(r + 1) * size + c] ?? 0) &&
        v === (modules[(r + 1) * size + c + 1] ?? 0)
      ) {
        score += 3;
      }
    }
  }
  return score;
}

export function buildQrMatrix(text: string): {
  readonly size: number;
  readonly modules: Uint8Array;
} {
  const bytes = new TextEncoder().encode(text);
  // Byte mode overhead is 12 bits (4 mode + 8 count) => max bytes = totalDataCodewords - 2
  const spec =
    VERSIONS_H.find((v) => bytes.length <= v.totalDataCodewords - 2) ??
    VERSIONS_H[VERSIONS_H.length - 1]!;
  const safeBytes =
    bytes.length <= spec.totalDataCodewords - 2
      ? bytes
      : bytes.slice(0, spec.totalDataCodewords - 2);

  const dataCw = encodeDataCodewords(safeBytes, spec.totalDataCodewords);
  const fullCw = interleaveBlocks(dataCw, spec.groups);

  const size = spec.size;
  const base = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r * size + c] = dark ? 1 : 0;
    isFunction[r * size + c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(top + dr, left + dc, inOuter && (onBorder || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const ar of spec.alignment) {
    for (const ac of spec.alignment) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 9) ||
        (ar >= size - 9 && ac <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(ar + dr, ac + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info cells & dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Place interleaved data + EC bits in zig-zag columns
  let bitIdx = 0;
  const totalBits = fullCw.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((size - 1 - right) >> 1) % 2 === 0;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunction[r * size + c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          const cw = fullCw[bitIdx >> 3] ?? 0;
          bit = (cw >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        base[r * size + c] = bit;
      }
    }
  }

  let bestModules = base;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunction[r * size + c] && maskCondition(mask, r, c)) {
          candidate[r * size + c] = (candidate[r * size + c] ?? 0) ^ 1;
        }
      }
    }
    // Format info: ECC Level H = 0b10
    const fmt = bchFormatBits(0b10, mask);
    const bit = (i: number) => (fmt >> i) & 1;
    const tlCoords: readonly [number, number][] = [
      [8, 0],
      [8, 1],
      [8, 2],
      [8, 3],
      [8, 4],
      [8, 5],
      [8, 7],
      [8, 8],
      [7, 8],
      [5, 8],
      [4, 8],
      [3, 8],
      [2, 8],
      [1, 8],
      [0, 8],
    ];
    for (let i = 0; i < 15; i += 1) {
      const [r, c] = tlCoords[i]!;
      candidate[r * size + c] = bit(14 - i);
    }
    for (let i = 0; i < 7; i += 1) {
      candidate[(size - 1 - i) * size + 8] = bit(i);
    }
    for (let i = 0; i < 8; i += 1) {
      candidate[8 * size + (size - 8 + i)] = bit(7 + i);
    }

    const p = penaltyScore(candidate, size);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestModules = candidate;
    }
  }

  return { size, modules: bestModules };
}

export interface QrCodeProps {
  readonly value: string;
  readonly pixelSize?: number;
  readonly centerQuietModules?: number;
}

export function QrCode({
  value,
  pixelSize = 186,
  centerQuietModules = 9,
}: QrCodeProps): React.ReactElement {
  const { size, pathD } = useMemo(() => {
    const matrix = buildQrMatrix(value);
    const center = Math.floor(matrix.size / 2);
    const half = Math.floor(centerQuietModules / 2);
    const parts: string[] = [];

    for (let r = 0; r < matrix.size; r += 1) {
      for (let c = 0; c < matrix.size; c += 1) {
        if (
          centerQuietModules > 0 &&
          Math.abs(r - center) <= half &&
          Math.abs(c - center) <= half
        ) {
          continue;
        }
        if (matrix.modules[r * matrix.size + c] === 1) {
          parts.push(`M${c} ${r}h1v1h-1z`);
        }
      }
    }
    return { size: matrix.size, pathD: parts.join("") };
  }, [value, centerQuietModules]);

  const quiet = 1;
  const viewBox = `-${quiet} -${quiet} ${size + quiet * 2} ${size + quiet * 2}`;

  return (
    <svg
      width={pixelSize}
      height={pixelSize}
      viewBox={viewBox}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Solana deposit QR code for ${value}`}
      style={{ display: "block", backgroundColor: "#FFFFFF" }}
    >
      <rect
        x={-quiet}
        y={-quiet}
        width={size + quiet * 2}
        height={size + quiet * 2}
        fill="#FFFFFF"
      />
      <path d={pathD} fill="#08090C" />
    </svg>
  );
}
