// @vitest-environment node

import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALLOWED_PROGRAM_IDS,
  validateVersionedTxPolicy,
} from "../src/wallet/txPolicy";

const options = { numRuns: 150 };
const payer = Keypair.generate().publicKey;
const recipient = Keypair.generate().publicKey;
const blockhash = Keypair.generate().publicKey.toBase58();
const u64Max = (1n << 64n) - 1n;
const mockInput = fc.record({
  transfers: fc.array(fc.bigInt({ min: 0n, max: u64Max }), {
    minLength: 1,
    maxLength: 5,
  }),
  units: fc.integer({ min: 1, max: 1_400_000 }),
  microLamports: fc.bigInt({ min: 0n, max: u64Max }),
  slippageBps: fc.integer({ min: 1, max: 5000 }),
});
type MockInput =
  typeof mockInput extends fc.Arbitrary<infer Input> ? Input : never;

function transaction(instructions: TransactionInstruction[]) {
  return new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message(),
  );
}

function mockInstructions(input: MockInput) {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: input.units }),
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: input.microLamports,
    }),
    new TransactionInstruction({
      programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
      keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
      data: Buffer.from(
        JSON.stringify({
          kind: "AXIOM_GUARD_TRADE",
          slippageBps: input.slippageBps,
        }),
      ),
    }),
    ...input.transfers.map((lamports) =>
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: recipient,
        lamports,
      }),
    ),
  ];
}

function outflow(input: MockInput) {
  return (
    input.transfers.reduce((sum, value) => sum + value, 0n) +
    (BigInt(input.units) * input.microLamports + 999_999n) / 1_000_000n
  );
}

function validate(bytes: Uint8Array, cap: bigint) {
  return validateVersionedTxPolicy({
    unsignedTxBase64: Buffer.from(bytes).toString("base64"),
    expectedFeePayer: payer.toBase58(),
    maxSolOutflowLamports: cap,
  });
}

describe("transaction signing policy properties", () => {
  it("always accepts allowlisted unsigned mock transactions at and below the exact cap", () => {
    fc.assert(
      fc.property(
        mockInput,
        fc.bigInt({ min: 0n, max: u64Max }),
        (input, margin) => {
          const bytes = transaction(mockInstructions(input)).serialize();
          for (const cap of [outflow(input), outflow(input) + margin]) {
            const accepted = validate(bytes, cap);
            expect(accepted).toBeInstanceOf(VersionedTransaction);
            expect(Buffer.from(accepted.serialize())).toEqual(
              Buffer.from(bytes),
            );
          }
        },
      ),
      options,
    );
  });

  it("never approves unknown program IDs even among otherwise valid instructions", () => {
    const unknownProgram = fc
      .uint8Array({ minLength: 32, maxLength: 32 })
      .map((bytes) => new PublicKey(bytes))
      .filter((key) => !DEFAULT_ALLOWED_PROGRAM_IDS.has(key.toBase58()));
    fc.assert(
      fc.property(
        mockInput,
        unknownProgram,
        fc.uint8Array({ maxLength: 32 }),
        fc.nat(),
        (input, program, data, position) => {
          const instructions = mockInstructions(input);
          instructions.splice(
            position % (instructions.length + 1),
            0,
            new TransactionInstruction({
              programId: program,
              keys: [],
              data: Buffer.from(data),
            }),
          );
          expect(() =>
            validate(transaction(instructions).serialize(), outflow(input)),
          ).toThrow("program is not allowed");
        },
      ),
      options,
    );
  });

  it("rejects aggregate transfers and compute fees even one lamport over the cap", () => {
    fc.assert(
      fc.property(mockInput, (input) => {
        const instructions = mockInstructions(input);
        instructions.push(
          SystemProgram.transfer({
            fromPubkey: payer,
            toPubkey: recipient,
            lamports: 1n,
          }),
        );
        const bytes = transaction(instructions).serialize();
        expect(() => validate(bytes, outflow(input))).toThrow(
          "SOL outflow exceeds limit",
        );
        expect(validate(bytes, outflow(input) + 1n)).toBeInstanceOf(
          VersionedTransaction,
        );
      }),
      options,
    );
  });

  it("counts multiple individually affordable debits together above Number.MAX_SAFE_INTEGER", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 9_007_199_254_740_993n, max: u64Max }),
        fc.bigInt({ min: 1n, max: 1_000_000n }),
        (cap, extra) => {
          const bytes = transaction(
            [cap, extra].map((lamports) =>
              SystemProgram.transfer({
                fromPubkey: payer,
                toPubkey: recipient,
                lamports,
              }),
            ),
          ).serialize();
          expect(() => validate(bytes, cap)).toThrow(
            "SOL outflow exceeds limit",
          );
          expect(validate(bytes, cap + extra)).toBeInstanceOf(
            VersionedTransaction,
          );
        },
      ),
      options,
    );
  });

  it("rejects malformed base64 independently of the payload", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 800 }),
        fc.constantFrom("!", "-", "_", "\n", " "),
        fc.nat(),
        (bytes, invalid, index) => {
          const encoded = Buffer.from(bytes).toString("base64");
          const split = index % (encoded.length + 1);
          expect(() =>
            validateVersionedTxPolicy({
              unsignedTxBase64:
                encoded.slice(0, split) + invalid + encoded.slice(split),
              expectedFeePayer: payer.toBase58(),
              maxSolOutflowLamports: u64Max,
            }),
          ).toThrow();
        },
      ),
      options,
    );
  });

  it.each(["truncated", "unsupported version", "trailing bytes"] as const)(
    "rejects %s versioned payloads",
    (mutation) => {
      fc.assert(
        fc.property(mockInput, fc.nat(), (input, index) => {
          const valid = transaction(mockInstructions(input)).serialize();
          let malformed: Uint8Array;
          if (mutation === "truncated")
            malformed = valid.slice(0, index % valid.length);
          else if (mutation === "unsupported version") {
            malformed = Uint8Array.from(valid);
            // One shortvec signature count byte, followed by one 64-byte signature.
            expect(malformed[65]).toBe(0x80);
            malformed[65] = 0x80 | (1 + (index % 127));
          } else malformed = Uint8Array.from([...valid, index % 256]);
          expect(() => validate(malformed, outflow(input))).toThrow();
        }),
        options,
      );
    },
  );

  it("never approves random payloads too short to hold a versioned transaction", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        expect(() => validate(bytes, u64Max)).toThrow();
      }),
      options,
    );
  });
});
