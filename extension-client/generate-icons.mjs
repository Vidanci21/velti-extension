import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const dir = new URL("./public/icons/", import.meta.url);
mkdirSync(dir, { recursive: true });

const table = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type, data) {
  const label = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  let crc = 0xffffffff;
  for (const byte of Buffer.concat([label, data])) {
    crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  }
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, label, data, tail]);
}

function pointToSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function roundedSquareSdf(x, y, half, radius) {
  const qx = Math.abs(x) - (half - radius);
  const qy = Math.abs(y) - (half - radius);
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    radius
  );
}

for (const size of [16, 32, 48, 128]) {
  const rows = [];
  const stroke = size <= 16 ? 0.14 : 0.115;
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const ux = ((x + 0.5) / size) * 2 - 1;
      const uy = ((y + 0.5) / size) * 2 - 1;
      const bgDist = roundedSquareSdf(ux, uy, 0.92, 0.28);
      const offset = 1 + x * 4;
      if (bgDist > 0.02) {
        row[offset] = 0;
        row[offset + 1] = 0;
        row[offset + 2] = 0;
        row[offset + 3] = 0;
        continue;
      }

      // Subtle 1px-like ceramic rim
      const isRim = bgDist > -0.06;
      let r = isRim ? 42 : 16;
      let g = isRim ? 46 : 18;
      let b = isRim ? 54 : 23;

      // Crisp geometric "V" monogram
      const dLeft = pointToSegDist(ux, uy, -0.46, -0.42, 0.0, 0.48);
      const dRight = pointToSegDist(ux, uy, 0.0, 0.48, 0.46, -0.42);
      const dV = Math.min(dLeft, dRight);
      if (dV <= stroke) {
        // Subtle mint-porcelain gradient along Y
        const t = Math.max(0, Math.min(1, (uy + 0.45) / 0.95));
        r = Math.round(240 - t * 188);
        g = Math.round(248 - t * 34);
        b = Math.round(245 - t * 89);
      }

      const alpha = bgDist <= 0 ? 255 : Math.max(0, Math.round((1 - bgDist / 0.02) * 255));
      row[offset] = r;
      row[offset + 1] = g;
      row[offset + 2] = b;
      row[offset + 3] = alpha;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  writeFileSync(
    new URL(`icon-${size}.png`, dir),
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(Buffer.concat(rows))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
