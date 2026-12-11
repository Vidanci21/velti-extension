import { Keypair, PublicKey } from "@solana/web3.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decodeBase58,
  encodeBase58,
  isValidSolanaPublicKey,
} from "../src/shared/base58";

function refIsSolanaPublicKey(value: unknown): boolean {
  if (typeof value !== "string" || value.length < 32 || value.length > 44) {
    return false;
  }
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}

describe("pure-TS base58 and Solana public key parity", () => {
  it("matches PublicKey on canonical valid Solana keys", () => {
    const valid = [
      "11111111111111111111111111111111",
      "So11111111111111111111111111111111111111112",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
      "9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU",
      new PublicKey(new Uint8Array(32).fill(0xff)).toBase58(),
      new PublicKey(new Uint8Array(32).fill(0x00)).toBase58(),
      ...Array.from({ length: 20 }, () =>
        Keypair.generate().publicKey.toBase58(),
      ),
    ];
    for (const key of valid) {
      expect(isValidSolanaPublicKey(key), key).toBe(true);
      expect(isValidSolanaPublicKey(key)).toBe(refIsSolanaPublicKey(key));
      const decoded = decodeBase58(key);
      expect(decoded).not.toBeNull();
      expect(decoded?.length).toBe(32);
      expect(encodeBase58(decoded!)).toBe(key);
    }
  });

  it("matches PublicKey on invalid inputs, non-32-byte keys, and bad characters", () => {
    const invalid: unknown[] = [
      "",
      "1",
      "1111111111111111111111111111111",
      "111111111111111111111111111111111",
      "0OIl",
      "So1111111111111111111111111111111111111111O",
      "So1111111111111111111111111111111111111111l",
      "So1111111111111111111111111111111111111111I",
      "So11111111111111111111111111111111111111110",
      "JEKNVnkbo3jma5nREBBJCDoXFVeKkD56V3xKrvRmWxFG9999999",
      encodeBase58(new Uint8Array(31).fill(7)),
      encodeBase58(new Uint8Array(33).fill(7)),
      " 9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU",
      null,
      undefined,
      123,
      {},
      [],
    ];
    for (const candidate of invalid) {
      expect(isValidSolanaPublicKey(candidate), String(candidate)).toBe(
        refIsSolanaPublicKey(candidate),
      );
      expect(isValidSolanaPublicKey(candidate), String(candidate)).toBe(false);
    }
  });

  it("roundtrips arbitrary byte arrays and matches PublicKey under fast-check", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 64 }), (bytes) => {
        const encoded = encodeBase58(bytes);
        const decoded = decodeBase58(encoded);
        expect(decoded).toEqual(bytes);
        expect(isValidSolanaPublicKey(encoded)).toBe(
          refIsSolanaPublicKey(encoded),
        );
      }),
      { numRuns: 200 },
    );

    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 50 }), (candidate) => {
        expect(isValidSolanaPublicKey(candidate)).toBe(
          refIsSolanaPublicKey(candidate),
        );
      }),
      { numRuns: 300 },
    );
  });
});
