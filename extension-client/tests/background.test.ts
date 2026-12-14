// @vitest-environment node
import { webcrypto } from "node:crypto";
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
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type BackgroundDependencies,
  BackgroundService,
} from "../src/background";
import { apiClient } from "../src/shared/apiClient";
import type { RuntimeRequest } from "../src/shared/messages";
import { extractFirstSignatureBase58 } from "../src/wallet/crypto";
import { Keystore } from "../src/wallet/keystore";
import {
  deriveAssociatedTokenAddress,
  validateSolanaTransferPolicy,
} from "../src/wallet/txPolicy";

const popup = {
  id: "extension",
  url: "chrome-extension://extension/src/popup/index.html",
};
const password = "TestVault_Key1!";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function fixture() {
  vi.stubGlobal("crypto", webcrypto);
  const values: Record<string, unknown> = {};
  const keystore = new Keystore({
    get: async (key) => values[key],
    set: async (items) => {
      Object.assign(values, items);
    },
    remove: async (key) => {
      delete values[key];
    },
  });
  let sequence = 0;
  const api = {
    ...apiClient,
    authChallenge: vi.fn(async (wallet: string) => ({
      wallet,
      nonce: "a".repeat(64),
      message: `Velti Auth\nWallet: ${wallet}\nNonce: ${"a".repeat(64)}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    })),
    authVerify: vi.fn<BackgroundDependencies["api"]["authVerify"]>(
      async ({ wallet }) => {
        const iat = Math.floor(Date.now() / 1000);
        sequence++;
        return {
          wallet,
          expiresAt: new Date((iat + 3600) * 1000).toISOString(),
          token: `header.${Buffer.from(JSON.stringify({ sub: wallet, iat, exp: iat + 3600, jti: sequence })).toString("base64url")}.signature`,
        };
      },
    ),
  };
  const service = new BackgroundService({
    extensionId: popup.id,
    popupUrl: popup.url,
    keystore,
    api,
    rpc: { sendRawTransaction: vi.fn(), confirmTransaction: vi.fn() },
    guardFactory: () => ({
      start() {},
      stop() {},
      isConnected: () => false,
      subscribe() {},
      unsubscribe() {},
    }),
    loadSubscriptions: async () => [],
    saveSubscriptions: async () => {},
    broadcast: async () => {},
    notify: async () => {},
  });
  const call = (message: RuntimeRequest) => service.handle(message, popup);
  expect(
    await call({
      type: "IMPORT_WALLET",
      input: `${"abandon ".repeat(11)}about`,
      password,
    }),
  ).toMatchObject({ ok: true });
  const vault = await keystore.getWallet();
  if (vault?.version !== 3 || !vault.publicKey)
    throw new Error("Expected Solana wallet");
  return { call, service, api, solana: vault.publicKey };
}

const TOKEN_PROGRAM = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const ATA_PROGRAM = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
const BLOCKHASH = Keypair.generate().publicKey.toBase58();

function buildUnsignedTx(
  payer: PublicKey,
  instructions: TransactionInstruction[],
): string {
  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer,
      recentBlockhash: BLOCKHASH,
      instructions,
    }).compileToV0Message(),
  );
  return Buffer.from(tx.serialize()).toString("base64");
}

function makeSplTransferCheckedIx(
  source: PublicKey,
  mint: PublicKey,
  destination: PublicKey,
  owner: PublicKey,
  amount: bigint,
  decimals: number,
): TransactionInstruction {
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0);
  data.writeBigUInt64LE(amount, 1);
  data.writeUInt8(decimals, 9);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

function makeAtaIdempotentIx(
  payer: PublicKey,
  ata: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

describe("Solana zero-fee withdrawal & local transfer policy", () => {
  it("builds, validates, signs, relays, and single-use consumes a native SOL withdrawal", async () => {
    const f = await fixture();
    const payer = new PublicKey(f.solana);
    const recipient = Keypair.generate().publicKey;
    const rawAmount = 250_000_000n; // 0.25 SOL
    const unsignedTxBase64 = buildUnsignedTx(payer, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }),
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: recipient,
        lamports: rawAmount,
      }),
    ]);

    f.api.buildSolanaTransfer = vi.fn(async () => ({
      requestId: "sol-transfer-1",
      chain: "solana" as const,
      wallet: f.solana,
      recipient: recipient.toBase58(),
      decimals: 9,
      amountHuman: "0.25",
      rawAmount: rawAmount.toString(),
      protocolFeeLamports: "0" as const,
      estimatedNetworkFeeLamports: "5000",
      priorityFeeLamports: "0",
      createsRecipientAta: false,
      unsignedTxBase64,
      recentBlockhash: BLOCKHASH,
      mode: "mock" as const,
    }));
    f.api.relaySolanaTx = vi.fn(async (body) => ({
      txSignature: extractFirstSignatureBase58(body.signedTxBase64),
      channel: "rpc" as const,
      confirmed: true,
      mode: "mock" as const,
      timestamp: new Date().toISOString(),
    }));

    try {
      const built = await f.call({
        type: "API_SOL_BUILD_TRANSFER",
        body: {
          wallet: f.solana,
          recipient: recipient.toBase58(),
          amountHuman: "0.25",
        },
      });
      expect(built.ok).toBe(true);

      const relayed = await f.call({
        type: "SIGN_AND_SEND_SOL_TRANSFER",
        requestId: "sol-transfer-1",
      });
      expect(relayed.ok).toBe(true);
      expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(1);

      // Single-use build consumption prevents replay
      const replay = await f.call({
        type: "SIGN_AND_SEND_SOL_TRANSFER",
        requestId: "sol-transfer-1",
      });
      expect(replay.ok).toBe(false);

      // Content script sender cannot initiate withdrawals
      const fromContent = await f.service.handle(
        {
          type: "API_SOL_BUILD_TRANSFER",
          body: {
            wallet: f.solana,
            recipient: recipient.toBase58(),
            amountHuman: "0.1",
          },
        },
        {
          id: popup.id,
          url: "https://axiom.trade/meme/test",
          tab: { id: 1, url: "https://axiom.trade/meme/test" },
        },
      );
      expect(fromContent.ok).toBe(false);
    } finally {
      await f.call({ type: "LOCK_WALLET" });
    }
  });

  it("supports SPL USDT transfer with idempotent recipient ATA creation and rejects hidden fees or recipient swaps", async () => {
    const f = await fixture();
    const payer = new PublicKey(f.solana);
    const recipient = Keypair.generate().publicKey;
    const attacker = Keypair.generate().publicKey;
    const usdtMint = new PublicKey(
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    );
    const sourceAta = deriveAssociatedTokenAddress(
      payer,
      usdtMint,
      TOKEN_PROGRAM,
    );
    const destAta = deriveAssociatedTokenAddress(
      recipient,
      usdtMint,
      TOKEN_PROGRAM,
    );
    const rawAmount = 12_500_000n; // 12.50 USDT

    const validSplTx = buildUnsignedTx(payer, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 150_000 }),
      makeAtaIdempotentIx(payer, destAta, recipient, usdtMint),
      makeSplTransferCheckedIx(
        sourceAta,
        usdtMint,
        destAta,
        payer,
        rawAmount,
        6,
      ),
    ]);

    expect(() =>
      validateSolanaTransferPolicy({
        unsignedTxBase64: validSplTx,
        expectedFeePayer: f.solana,
        expectedRecipient: recipient.toBase58(),
        expectedRawAmount: rawAmount,
        expectedTokenMint: usdtMint.toBase58(),
        expectedTokenProgramId: TOKEN_PROGRAM.toBase58(),
        expectedDecimals: 6,
        allowCreateRecipientAta: true,
      }),
    ).not.toThrow();

    // Hidden SOL fee transfer inside a SOL withdrawal must be rejected
    const hiddenFeeSolTx = buildUnsignedTx(payer, [
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: recipient,
        lamports: 100_000_000n,
      }),
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: attacker,
        lamports: 150_000n,
      }),
    ]);
    expect(() =>
      validateSolanaTransferPolicy({
        unsignedTxBase64: hiddenFeeSolTx,
        expectedFeePayer: f.solana,
        expectedRecipient: recipient.toBase58(),
        expectedRawAmount: 100_000_000n,
      }),
    ).toThrow(/unexpected system transfer destination|exactly one SOL/);

    // Redirecting SPL transfer destination to attacker ATA must be rejected
    const attackerAta = deriveAssociatedTokenAddress(
      attacker,
      usdtMint,
      TOKEN_PROGRAM,
    );
    const tamperedSplTx = buildUnsignedTx(payer, [
      makeSplTransferCheckedIx(
        sourceAta,
        usdtMint,
        attackerAta,
        payer,
        rawAmount,
        6,
      ),
    ]);
    expect(() =>
      validateSolanaTransferPolicy({
        unsignedTxBase64: tamperedSplTx,
        expectedFeePayer: f.solana,
        expectedRecipient: recipient.toBase58(),
        expectedRawAmount: rawAmount,
        expectedTokenMint: usdtMint.toBase58(),
        expectedTokenProgramId: TOKEN_PROGRAM.toBase58(),
        expectedDecimals: 6,
      }),
    ).toThrow("token transfer destination mismatch");

    await f.call({ type: "LOCK_WALLET" });
  });
});
