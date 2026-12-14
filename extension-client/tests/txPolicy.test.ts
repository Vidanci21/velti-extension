// @vitest-environment node

import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALLOWED_PROGRAM_IDS,
  deriveWsolAta,
  JITO_TIP_ACCOUNTS,
  JUPITER_PROGRAM_ID,
  VELTI_TREASURY_WALLET,
  validateVersionedTxPolicy,
} from "../src/wallet/txPolicy";

const payer = Keypair.generate();
const recipient = Keypair.generate().publicKey;
const blockhash = Keypair.generate().publicKey.toBase58();
const router = new PublicKey(JUPITER_PROGRAM_ID);
const serialize = (tx: VersionedTransaction): string =>
  Buffer.from(tx.serialize()).toString("base64");
function transaction(
  instructions: TransactionInstruction[],
  tables: AddressLookupTableAccount[] = [],
): VersionedTransaction {
  return new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer.publicKey,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message(tables),
  );
}
function validate(tx: VersionedTransaction, cap = 100n) {
  return validateVersionedTxPolicy({
    unsignedTxBase64: serialize(tx),
    expectedFeePayer: payer.publicKey.toBase58(),
    maxSolOutflowLamports: cap,
  });
}
const transfer = (lamports: bigint) =>
  SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: recipient,
    lamports,
  });
function table(addresses: PublicKey[]): AddressLookupTableAccount {
  return new AddressLookupTableAccount({
    key: Keypair.generate().publicKey,
    state: {
      deactivationSlot: 0xffffffffffffffffn,
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      authority: undefined,
      addresses,
    },
  });
}
const invoke = (programId: PublicKey, keys: PublicKey[] = []) =>
  new TransactionInstruction({
    programId,
    keys: keys.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })),
    data: Buffer.alloc(0),
  });

describe("versioned transaction signing policy", () => {
  it("accepts a bounded allowed transaction and sums all payer transfers", () => {
    expect(
      validate(transaction([transfer(40n), transfer(60n)])),
    ).toBeInstanceOf(VersionedTransaction);
    expect(() => validate(transaction([transfer(60n), transfer(60n)]))).toThrow(
      "outflow",
    );
  });
  it("uses exact u64 bigint accounting above Number.MAX_SAFE_INTEGER", () => {
    const large = 9_007_199_254_740_993n;
    expect(() =>
      validate(transaction([transfer(large), transfer(1n)]), large),
    ).toThrow("outflow");
    expect(validate(transaction([transfer(large)]), large)).toBeDefined();
  });
  it("rejects a wrong fee payer and invalid caps", () => {
    const tx = transaction([transfer(1n)]);
    expect(() =>
      validateVersionedTxPolicy({
        unsignedTxBase64: serialize(tx),
        expectedFeePayer: recipient.toBase58(),
        maxSolOutflowLamports: 100n,
      }),
    ).toThrow("payer");
    expect(() => validate(tx, -1n)).toThrow("limit");
  });
  it("rejects unknown programs and honors an explicit replacement allowlist", () => {
    const unknown = Keypair.generate().publicKey;
    const tx = transaction([invoke(unknown)]);
    expect(() => validate(tx)).toThrow("not allowed");
    expect(
      validateVersionedTxPolicy({
        unsignedTxBase64: serialize(tx),
        expectedFeePayer: payer.publicKey.toBase58(),
        maxSolOutflowLamports: 0n,
        allowedProgramIds: new Set([unknown.toBase58()]),
      }),
    ).toBeDefined();
    expect(() =>
      validateVersionedTxPolicy({
        unsignedTxBase64: serialize(transaction([transfer(0n)])),
        expectedFeePayer: payer.publicKey.toBase58(),
        maxSolOutflowLamports: 0n,
        allowedProgramIds: new Set(),
      }),
    ).toThrow("not allowed");
    expect(DEFAULT_ALLOWED_PROGRAM_IDS.size).toBe(9);
  });
  it.each([
    Buffer.alloc(0),
    Buffer.from([2, 0, 0, 0]),
    Buffer.alloc(13),
    Buffer.from([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  ])("rejects malformed or unsupported system instructions", (data) => {
    const ix = transfer(1n);
    ix.data = data;
    expect(() => validate(transaction([ix]))).toThrow("system transfer");
  });
  it("rejects create-account and seeded-transfer debit bypasses", () => {
    const create = SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: recipient,
      lamports: 100000,
      space: 0,
      programId: SystemProgram.programId,
    });
    // Remove the extra signer to ensure this tests opcode handling directly.
    const account = create.keys[1];
    if (account) account.isSigner = false;
    expect(() => validate(transaction([create]))).toThrow("system transfer");
    const seeded = SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      basePubkey: payer.publicKey,
      toPubkey: recipient,
      lamports: 100000,
      seed: "x",
      programId: SystemProgram.programId,
    });
    expect(() => validate(transaction([seeded]))).toThrow("system transfer");
  });
  it("rejects malformed transfer accounts and unexpected debit sources", () => {
    const missing = transfer(1n);
    missing.keys.pop();
    expect(() => validate(transaction([missing]))).toThrow("system transfer");
    const other = SystemProgram.transfer({
      fromPubkey: recipient,
      toPubkey: payer.publicKey,
      lamports: 1n,
    });
    const source = other.keys[0];
    if (source) source.isSigner = false;
    expect(() => validate(transaction([other]))).toThrow("source");
  });
  it("rejects additional signers and transactions already carrying a signature", () => {
    const signed = transaction([transfer(1n)]);
    signed.sign([payer]);
    expect(() => validate(signed)).toThrow("unsigned");
    const extra = invoke(router);
    extra.keys.push({ pubkey: recipient, isSigner: true, isWritable: false });
    expect(() => validate(transaction([extra]))).toThrow(
      "signing capabilities",
    );
  });
  it("rejects token approvals, authority changes, burns and unknown extension operations", () => {
    for (const program of [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ]) {
      for (const opcode of [4, 6, 8, 13, 15, 26, 255]) {
        const ix = invoke(new PublicKey(program));
        ix.data = Buffer.from([opcode]);
        expect(() => validate(transaction([ix]))).toThrow("token authority");
      }
    }
  });
  it("rejects direct token and WSOL transfers even with payer authority and a router", () => {
    const source = Keypair.generate().publicKey;
    const mint = new PublicKey("So11111111111111111111111111111111111111112");
    const tokenProgram = new PublicKey(
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    );
    for (const tag of [3, 12]) {
      const data = Buffer.alloc(tag === 3 ? 9 : 10);
      data[0] = tag;
      data.writeBigUInt64LE(0xffffffffffffffffn, 1);
      if (tag === 12) data[9] = 9;
      const accounts =
        tag === 3
          ? [source, recipient, payer.publicKey]
          : [source, mint, recipient, payer.publicKey];
      const ix = new TransactionInstruction({
        programId: tokenProgram,
        data,
        keys: accounts.map((pubkey) => ({
          pubkey,
          isSigner: pubkey.equals(payer.publicKey),
          isWritable: !pubkey.equals(payer.publicKey),
        })),
      });
      expect(() => validate(transaction([invoke(router), ix]), 0n)).toThrow(
        "token authority",
      );
    }
  });
  it("rejects a compute fee that evades the visible transfer cap", () => {
    const tx = transaction([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000_000n }),
      transfer(1n),
    ]);
    expect(() => validate(tx, 1_000_000n)).toThrow("outflow");
    expect(validate(tx, 1_000_001n)).toBeDefined();
  });
  it("rejects malformed Base64, garbage bytes and trailing transaction data", () => {
    const encoded = serialize(transaction([transfer(1n)]));
    for (const value of [
      `${encoded}!`,
      `${encoded}\n`,
      "not a tx",
      Buffer.from([1, 2, 3]).toString("base64"),
      Buffer.concat([
        Buffer.from(encoded, "base64"),
        Buffer.from([0]),
      ]).toString("base64"),
    ]) {
      expect(() =>
        validateVersionedTxPolicy({
          unsignedTxBase64: value,
          expectedFeePayer: payer.publicKey.toBase58(),
          maxSolOutflowLamports: 100n,
        }),
      ).toThrow();
    }
  });
  it("allows Jupiter ALT accounts with fully static bounded system transfers", () => {
    const lookup = Keypair.generate().publicKey;
    const tx = transaction(
      [invoke(router, [lookup]), transfer(50n)],
      [table([lookup])],
    );
    expect(tx.message.addressTableLookups.length).toBe(1);
    expect(validate(tx)).toBeDefined();
    expect(() => validate(tx, 49n)).toThrow("outflow");
  });
  it("rejects non-Jupiter ALT transactions and accepts bounded loaded destinations", () => {
    const noRouter = transaction([transfer(1n)], [table([recipient])]);
    expect(() => validate(noRouter)).toThrow("Jupiter");
    const unresolved = transaction(
      [invoke(router), transfer(1n)],
      [table([recipient])],
    );
    expect(validate(unresolved)).toBeDefined();
  });
  it("rejects lookup-backed transfer sources", () => {
    const loaded = Keypair.generate().publicKey;
    const tx = transaction(
      [invoke(router, [loaded]), transfer(1n)],
      [table([loaded])],
    );
    const system = tx.message.compiledInstructions[1];
    if (!system) throw new Error("test fixture missing system transfer");
    system.accountKeyIndexes[0] = tx.message.staticAccountKeys.length;
    expect(() => validate(tx)).toThrow("static accounts");
  });
  it("rejects lookup-backed program IDs even in a Jupiter transaction", () => {
    const loaded = Keypair.generate().publicKey;
    const tx = transaction(
      [invoke(router, [loaded]), transfer(1n)],
      [table([loaded])],
    );
    const system = tx.message.compiledInstructions[1];
    if (!system) throw new Error("test fixture missing system transfer");
    system.programIdIndex = tx.message.staticAccountKeys.length;
    expect(() => validate(tx)).toThrow("unresolved program");
  });
});

describe("independent fee budgets", () => {
  it("rejects an excessive priority fee even with unused aggregate budget", () => {
    const tx = transaction([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000n }),
      transfer(1n),
    ]);
    const input = {
      unsignedTxBase64: serialize(tx),
      expectedFeePayer: payer.publicKey.toBase58(),
      maxSolOutflowLamports: 1_000_000n,
    };
    expect(() =>
      validateVersionedTxPolicy({ ...input, maxPriorityFeeLamports: 1999n }),
    ).toThrow("priority fee");
    expect(
      validateVersionedTxPolicy({ ...input, maxPriorityFeeLamports: 2000n }),
    ).toBeDefined();
  });
  it("bounds protocol fees and Jito tips separately at trusted destinations", () => {
    const treasury = Keypair.generate().publicKey;
    const tip = Keypair.generate().publicKey;
    const tx = transaction([
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: treasury,
        lamports: 600n,
      }),
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: tip,
        lamports: 400n,
      }),
    ]);
    const input = {
      unsignedTxBase64: serialize(tx),
      expectedFeePayer: payer.publicKey.toBase58(),
      maxSolOutflowLamports: 10_000n,
      maxProtocolFeeLamports: 600n,
      maxJitoTipLamports: 400n,
      maxPriorityFeeLamports: 0n,
      protocolFeeRecipients: new Set([treasury.toBase58()]),
      jitoTipRecipients: new Set([tip.toBase58()]),
    };
    expect(validateVersionedTxPolicy(input)).toBeDefined();
    expect(() =>
      validateVersionedTxPolicy({ ...input, maxProtocolFeeLamports: 599n }),
    ).toThrow("protocol fee");
    expect(() =>
      validateVersionedTxPolicy({ ...input, maxJitoTipLamports: 399n }),
    ).toThrow("Jito tip");
  });
  it("does not let system transfers consume unused priority fee allowance", () => {
    const input = {
      unsignedTxBase64: serialize(transaction([transfer(1001n)])),
      expectedFeePayer: payer.publicKey.toBase58(),
      maxSolOutflowLamports: 2000n,
      maxProtocolFeeLamports: 1000n,
      maxJitoTipLamports: 0n,
      maxPriorityFeeLamports: 1000n,
    };
    expect(() => validateVersionedTxPolicy(input)).toThrow("funding budget");
  });
  it("rejects arbitrary system transfer destinations even within outflow limit when strict destinations are required", () => {
    const attacker = Keypair.generate().publicKey;
    const wsolAta = new PublicKey(deriveWsolAta(payer.publicKey.toBase58()));
    const tip = new PublicKey([...JITO_TIP_ACCOUNTS][0]!);
    const treasury = new PublicKey(VELTI_TREASURY_WALLET);
    const baseInput = {
      expectedFeePayer: payer.publicKey.toBase58(),
      maxSolOutflowLamports: 100_000n,
      maxProtocolFeeLamports: 1_000n,
      maxJitoTipLamports: 500n,
      maxPriorityFeeLamports: 0n,
      maxSwapFundingLamports: 50_000n,
      protocolFeeRecipients: new Set([VELTI_TREASURY_WALLET]),
      jitoTipRecipients: JITO_TIP_ACCOUNTS,
      allowedSwapFundingDestinations: new Set([
        wsolAta.toBase58(),
        payer.publicKey.toBase58(),
      ]),
      requireKnownSystemDestinations: true,
    };
    const validTx = transaction([
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: wsolAta,
        lamports: 50_000n,
      }),
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: treasury,
        lamports: 1_000n,
      }),
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: tip,
        lamports: 500n,
      }),
    ]);
    expect(
      validateVersionedTxPolicy({
        ...baseInput,
        unsignedTxBase64: serialize(validTx),
      }),
    ).toBeDefined();

    const attackerTx = transaction([
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: attacker,
        lamports: 1_000n,
      }),
    ]);
    expect(() =>
      validateVersionedTxPolicy({
        ...baseInput,
        unsignedTxBase64: serialize(attackerTx),
      }),
    ).toThrow("unexpected system transfer destination");

    expect(() =>
      validateVersionedTxPolicy({
        ...baseInput,
        maxSwapFundingLamports: 0n,
        unsignedTxBase64: serialize(validTx),
      }),
    ).toThrow("swap funding exceeds limit");
  });
});
