const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function decodeBase58(s: string): Uint8Array | null {
  if (!s.length) return new Uint8Array(0);
  let z = 0,
    len = 0;
  while (s[z] === "1") z++;
  const b = new Uint8Array((((s.length - z) * 733) / 1000 + 1) >>> 0);
  for (let i = z; i < s.length; i++) {
    let c = A.indexOf(s[i]!);
    if (c < 0) return null;
    let j = 0;
    for (let k = b.length - 1; (c || j < len) && k >= 0; k--, j++) {
      c += 58 * b[k]!;
      b[k] = c & 255;
      c >>>= 8;
    }
    len = j;
  }
  let p = b.length - len;
  while (p < b.length && !b[p]) p++;
  const out = new Uint8Array(z + b.length - p);
  out.set(b.subarray(p), z);
  return out;
}

export function encodeBase58(bs: Uint8Array): string {
  if (!bs.length) return "";
  let z = 0,
    len = 0;
  while (z < bs.length && !bs[z]) z++;
  const b = new Uint8Array((((bs.length - z) * 138) / 100 + 1) >>> 0);
  for (let i = z; i < bs.length; i++) {
    let c = bs[i] ?? 0,
      j = 0;
    for (let k = b.length - 1; (c || j < len) && k >= 0; k--, j++) {
      c += 256 * (b[k] ?? 0);
      b[k] = c % 58;
      c = (c / 58) | 0;
    }
    len = j;
  }
  let p = b.length - len;
  while (p < b.length && !b[p]) p++;
  let out = "1".repeat(z);
  for (; p < b.length; p++) out += A[b[p] ?? 0] ?? "";
  return out;
}

export const isValidSolanaPublicKey = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length >= 32 &&
  v.length <= 44 &&
  decodeBase58(v)?.length === 32;
