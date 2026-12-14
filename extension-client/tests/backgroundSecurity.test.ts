// @vitest-environment node
import { webcrypto } from "node:crypto";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type {
  BuildTxRequest,
  BuildTxResponse,
  GuardServerEvent,
} from "../../shared-contracts/api-types";
import {
  type BackgroundDependencies,
  BackgroundService,
} from "../src/background";
import { apiClient } from "../src/shared/apiClient";
import type { GuardExecution, RuntimeRequest } from "../src/shared/messages";
import {
  decryptWalletMaterial,
  encryptSecretKey,
  exportSecretKeyBase58,
  extractFirstSignatureBase58,
} from "../src/wallet/crypto";
import { Keystore, type StorageAdapter } from "../src/wallet/keystore";
import { deriveWsolAta, VELTI_TREASURY_WALLET } from "../src/wallet/txPolicy";
import { legacyV2Vault } from "./legacyVaultFixture";
import { health } from "./uiFixtures";

beforeAll(() => vi.stubGlobal("crypto", webcrypto));
const popup = {
  id: "extension",
  url: "chrome-extension://extension/src/popup/index.html",
};
const content = {
  id: "extension",
  url: "https://axiom.trade/meme/test",
  tab: { url: "https://axiom.trade/meme/test" },
};
const password = "Correct_Vault1!";
async function fixture() {
  const keypair = Keypair.generate();
  const mint = Keypair.generate().publicKey.toBase58();
  const values: Record<string, unknown> = {};
  const storage: StorageAdapter = {
    get: async (k) => values[k],
    set: async (items) => {
      Object.assign(values, items);
    },
    remove: async (k) => {
      delete values[k];
    },
  };
  const keystore = new Keystore(storage);
  await keystore.saveWallet(
    await encryptSecretKey(keypair.secretKey, password),
  );
  const wallet = keypair.publicKey.toBase58();
  const nonce = "a".repeat(64);
  const iat = Math.floor(Date.now() / 1000);
  const expiry = new Date((iat + 86_400) * 1000).toISOString();
  const token = `header.${Buffer.from(JSON.stringify({ sub: wallet, iat, exp: iat + 86_400 })).toString("base64url")}.signature`;
  const unsignedTxBase64 = Buffer.from(
    new VersionedTransaction(
      new TransactionMessage({
        payerKey: keypair.publicKey,
        recentBlockhash: mint,
        instructions: [
          SystemProgram.transfer({
            fromPubkey: keypair.publicKey,
            toPubkey: new PublicKey(deriveWsolAta(wallet)),
            lamports: 1000,
          }),
        ],
      }).compileToV0Message(),
    ).serialize(),
  ).toString("base64");
  const body: BuildTxRequest = {
    wallet,
    mint,
    side: "buy",
    platform: "axiom",
    amountSol: 0.000001,
    slippageBps: 100,
  };
  const build: BuildTxResponse = {
    requestId: "build-id",
    mint,
    side: "buy",
    platform: "axiom",
    unsignedTxBase64,
    recentBlockhash: mint,
    estimatedOutAmount: "10",
    priceImpactPct: 0,
    mode: "mock",
    feeBreakdown: {
      appliedTierCode: "STARTER_65",
      appliedTierBps: 65,
      platformBaseFeeBps: 95,
      grossVolumeUsd: 1,
      protocolFeeLamports: "0",
      protocolFeeUsd: 0,
      referrerSharePct: 0,
      referrerWallet: null,
      referrerFeeLamports: "0",
      treasuryFeeLamports: "0",
      jitoTipLamports: "0",
      savedVsPlatformUsd: 0,
    },
  };
  let onEvent: (event: GuardServerEvent) => void = () => {};
  const broadcast = vi.fn<
    (event: GuardServerEvent, execution?: GuardExecution) => Promise<void>
  >(async () => {});
  const api = {
    ...apiClient,
    health: vi.fn(async () => health),
    authChallenge: vi.fn(async () => ({
      wallet,
      nonce,
      message: `Velti Auth\nWallet: ${wallet}\nNonce: ${nonce}`,
      expiresAt: expiry,
    })),
    authVerify: vi.fn(async () => ({ wallet, token, expiresAt: expiry })),
    buildTx: vi.fn(async () => build),
    relaySolanaTx: vi.fn<BackgroundDependencies["api"]["relaySolanaTx"]>(
      async (body) => ({
        txSignature: extractFirstSignatureBase58(body.signedTxBase64),
        channel: body.channel ?? "rpc",
        confirmed: true,
        mode: "mock",
        timestamp: new Date().toISOString(),
      }),
    ),
    confirmTx: vi.fn(async () => ({
      recorded: true,
      duplicate: false,
      txSignature: "sig",
      stats: await apiClient.stats(wallet),
    })),
  };
  // Confirmation stats are not exposed by the router; avoid reaching the real network.
  api.confirmTx = vi.fn(async () => ({
    recorded: true,
    duplicate: false,
    txSignature: "sig",
    stats: {} as Awaited<ReturnType<typeof apiClient.stats>>,
  }));
  const guard = {
    start: vi.fn(),
    stop: vi.fn(),
    isConnected: () => false,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
  const rpc = {
    sendRawTransaction: vi.fn(async () => "live-signature"),
    confirmTransaction: vi.fn<
      BackgroundDependencies["rpc"]["confirmTransaction"]
    >(async () => ({ context: { slot: 1 }, value: { err: null } })),
  };
  const deps: BackgroundDependencies = {
    extensionId: "extension",
    popupUrl: popup.url,
    keystore,
    api,
    rpc,
    guardFactory: (callback) => {
      onEvent = callback;
      return guard;
    },
    loadSubscriptions: async () => [],
    saveSubscriptions: async () => {},
    broadcast,
    notify: async () => {},
  };
  const service = new BackgroundService(deps);
  const call = (message: RuntimeRequest, sender = popup) =>
    service.handle(message, sender);
  const unlock = () => call({ type: "UNLOCK_WALLET", password });
  return {
    service,
    call,
    unlock,
    token,
    api,
    guard,
    rpc,
    build,
    body,
    wallet,
    mint,
    keypair,
    broadcast,
    event: (event: GuardServerEvent) => onEvent(event),
    deps,
  };
}

describe("background security boundary", () => {
  it("rejects unknown senders, malformed payloads and content wallet operations", async () => {
    const f = await fixture();
    expect(
      (await f.call({ type: "GET_WALLET_STATUS" }, { ...popup, id: "other" }))
        .ok,
    ).toBe(false);
    expect((await f.service.handle({ type: "UNLOCK_WALLET" }, popup)).ok).toBe(
      false,
    );
    expect(
      (await f.service.handle({ type: "UNLOCK_WALLET", password }, content)).ok,
    ).toBe(false);
    expect(
      (
        await f.call(
          { type: "GET_WALLET_STATUS" },
          { ...popup, url: "https://evil.example" },
        )
      ).ok,
    ).toBe(false);
  });
  it("requires explicit import overwrite and allows trusted deletion while locked", async () => {
    const f = await fixture();
    expect(
      (
        await f.call({
          type: "IMPORT_WALLET",
          input: JSON.stringify([...f.keypair.secretKey]),
          password,
        })
      ).ok,
    ).toBe(false);
    expect((await f.call({ type: "DELETE_WALLET" })).ok).toBe(true);
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      ok: true,
      data: { exists: false, unlocked: false },
    });
  });
  it("unlocks without wiping the live key, authenticates once, and confirms signed trades", async () => {
    const f = await fixture();
    expect((await f.unlock()).ok).toBe(true);
    expect((await f.call({ type: "API_BUILD_TX", body: f.body })).ok).toBe(
      true,
    );
    const response = await f.call({
      type: "SIGN_AND_SEND_TX",
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    });
    expect(response).toMatchObject({ ok: true, data: { mode: "mock" } });
    expect(f.api.authVerify).toHaveBeenCalledOnce();
    expect(f.api.confirmTx).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet: f.wallet,
        mint: f.mint,
        grossVolumeUsd: 1,
      }),
      f.token,
    );
    expect(f.rpc.sendRawTransaction).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("rejects uncached bytes, cap escalation and trade metadata mismatches", async () => {
    const f = await fixture();
    await f.unlock();
    const sign = {
      type: "SIGN_AND_SEND_TX" as const,
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    };
    expect((await f.call(sign)).ok).toBe(false);
    await f.call({
      type: "API_BUILD_TX",
      body: { ...f.body, amountSol: 0.000000001 },
    });
    expect(
      (await f.call({ ...sign, maxSolOutflowLamports: "99999999999999" })).ok,
    ).toBe(false);
    expect((await f.call({ ...sign, grossVolumeUsd: 999 })).ok).toBe(false);
    expect(f.api.confirmTx).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("rejects mismatched wallet and mode, and consumes each build once", async () => {
    const f = await fixture();
    await f.unlock();
    expect(
      (
        await f.call({
          type: "API_BUILD_TX",
          body: { ...f.body, wallet: f.mint },
        })
      ).ok,
    ).toBe(false);
    await f.call({ type: "API_BUILD_TX", body: f.body });
    const sign = {
      type: "SIGN_AND_SEND_TX" as const,
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    };
    expect((await f.call({ ...sign, mode: "live" })).ok).toBe(false);
    expect((await f.call(sign)).ok).toBe(true);
    expect((await f.call(sign)).ok).toBe(false);
    await f.call({ type: "LOCK_WALLET" });
  });
  it("checks authenticated challenge text before signing it", async () => {
    const f = await fixture();
    await f.unlock();
    f.api.authChallenge.mockResolvedValue({
      ...(await f.api.authChallenge()),
      message: "arbitrary transaction authorization",
    });
    expect((await f.call({ type: "API_BUILD_TX", body: f.body })).ok).toBe(
      false,
    );
    expect(f.api.authVerify).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("invalidates in-flight authentication on lock", async () => {
    const f = await fixture();
    await f.unlock();
    let release:
      | ((value: Awaited<ReturnType<typeof apiClient.authChallenge>>) => void)
      | undefined;
    const challenge = await f.api.authChallenge();
    f.api.authChallenge.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = f.call({ type: "API_BUILD_TX", body: f.body });
    await vi.waitFor(() => expect(release).toBeDefined());
    await f.call({ type: "LOCK_WALLET" });
    release?.(challenge);
    expect((await pending).ok).toBe(false);
    expect(f.api.authVerify).not.toHaveBeenCalled();
  });
  it("broadcasts locked auto-exit and refuses wrong wallet events", async () => {
    const f = await fixture();
    await f.unlock();
    await f.call({
      type: "SUBSCRIBE_GUARD",
      subscription: {
        type: "SUBSCRIBE_POSITION",
        wallet: f.wallet,
        mint: f.mint,
        platform: "axiom",
        entryPriceUsd: 1,
        antiRugEnabled: true,
        trailingStopEnabled: false,
        trailingStopPct: 10,
      },
    });
    await f.call({ type: "LOCK_WALLET" });
    const event: GuardServerEvent = {
      type: "EXECUTE_AUTO_EXIT",
      alertId: "alert",
      wallet: f.wallet,
      mint: f.mint,
      platform: "axiom",
      reason: "SIMULATED_RUG",
      triggerDetail: "test",
      dumpPct: 10,
      currentPriceUsd: 0.9,
      sellPct: 100,
      unsignedTxBase64: f.build.unsignedTxBase64,
      recentBlockhash: f.mint,
      timestamp: new Date().toISOString(),
    };
    f.event({ ...event, wallet: f.mint });
    f.event(event);
    await vi.waitFor(() =>
      expect(f.broadcast).toHaveBeenCalledWith(
        event,
        expect.objectContaining({ status: "locked", mode: "mock" }),
      ),
    );
    expect(f.api.buildTx).not.toHaveBeenCalled();
  });
  it("rejects inflated backend protocol fees and unapproved Jito tips", async () => {
    const f = await fixture();
    await f.unlock();
    f.build.feeBreakdown;
    const original = f.build.feeBreakdown;
    f.api.buildTx.mockResolvedValue({
      ...f.build,
      feeBreakdown: {
        ...original,
        protocolFeeLamports: "100000000000",
        treasuryFeeLamports: "100000000000",
      },
    });
    await f.call({ type: "API_BUILD_TX", body: f.body });
    const sign = {
      type: "SIGN_AND_SEND_TX" as const,
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    };
    expect((await f.call(sign)).ok).toBe(false);
    f.api.buildTx.mockResolvedValue({
      ...f.build,
      feeBreakdown: { ...original, jitoTipLamports: "100000000000" },
    });
    await f.call({ type: "API_BUILD_TX", body: f.body });
    expect((await f.call(sign)).ok).toBe(false);
    expect(f.api.confirmTx).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("preserves signed results when ledger confirmation fails and retries without another broadcast", async () => {
    const f = await fixture();
    await f.unlock();
    f.api.confirmTx.mockRejectedValueOnce(new Error("ledger unavailable"));
    await f.call({ type: "API_BUILD_TX", body: f.body });
    vi.useFakeTimers();
    const result = await f.call({
      type: "SIGN_AND_SEND_TX",
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    });
    expect(result).toMatchObject({
      ok: true,
      data: {
        confirmationPending: true,
        confirmationError: "ledger unavailable",
      },
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.api.confirmTx).toHaveBeenCalledTimes(2);
    expect(f.rpc.sendRawTransaction).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
    vi.useRealTimers();
  });

  it.each<RuntimeRequest>([
    { type: "CREATE_WALLET", password },
    { type: "IMPORT_WALLET", password, input: "secret", overwrite: true },
    { type: "UNLOCK_WALLET", password },
    { type: "EXPORT_PRIVATE_KEY", password },
    { type: "LOCK_WALLET" },
    { type: "DELETE_WALLET" },
    {
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
      },
    },
  ])("blocks sensitive $type from content senders", async (message) => {
    const f = await fixture();
    expect(await f.service.handle(message, content)).toMatchObject({
      ok: false,
      error: "Operation requires trusted extension popup",
    });
    expect(
      await f.service.handle(message, { ...popup, tab: { url: popup.url } }),
    ).toMatchObject({ ok: false });
    expect(await f.service.handle(message, { url: popup.url })).toMatchObject({
      ok: false,
      error: "Untrusted message sender",
    });
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      ok: true,
      data: { exists: true, unlocked: false },
    });
    expect(f.guard.start).not.toHaveBeenCalled();
  });
  it("imports over an existing wallet only with explicit trusted overwrite", async () => {
    const f = await fixture();
    const replacement = Keypair.generate();
    expect(
      await f.call({
        type: "IMPORT_WALLET",
        password,
        input: JSON.stringify([...replacement.secretKey]),
        overwrite: true,
      }),
    ).toMatchObject({
      ok: true,
      data: { publicKey: replacement.publicKey.toBase58() },
    });
    await f.call({ type: "LOCK_WALLET" });
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      ok: true,
      data: { publicKey: replacement.publicKey.toBase58() },
    });
  });
  it("reports failed auto-exit policy checks without signing", async () => {
    const f = await fixture();
    await f.unlock();
    await f.call({
      type: "SUBSCRIBE_GUARD",
      subscription: {
        type: "SUBSCRIBE_POSITION",
        wallet: f.wallet,
        mint: f.mint,
        platform: "axiom",
        entryPriceUsd: 1,
        antiRugEnabled: true,
        trailingStopEnabled: false,
        trailingStopPct: 10,
      },
    });
    f.api.buildTx.mockResolvedValue({ ...f.build, side: "sell" });
    const event: GuardServerEvent = {
      type: "EXECUTE_AUTO_EXIT",
      alertId: "fail",
      wallet: f.wallet,
      mint: f.mint,
      platform: "axiom",
      reason: "SIMULATED_RUG",
      triggerDetail: "test",
      dumpPct: 10,
      currentPriceUsd: 0.9,
      sellPct: 100,
      unsignedTxBase64: Buffer.from(
        new VersionedTransaction(
          new TransactionMessage({
            payerKey: Keypair.generate().publicKey,
            recentBlockhash: f.mint,
            instructions: [],
          }).compileToV0Message(),
        ).serialize(),
      ).toString("base64"),
      recentBlockhash: f.mint,
      timestamp: new Date().toISOString(),
    };
    f.event(event);
    await vi.waitFor(() =>
      expect(f.broadcast).toHaveBeenCalledWith(
        event,
        expect.objectContaining({ status: "failed", mode: "mock" }),
      ),
    );
    expect(f.api.confirmTx).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("does not queue or report success for a definite on-chain failure", async () => {
    const f = await fixture();
    await f.unlock();
    f.api.buildTx.mockResolvedValue({ ...f.build, mode: "live" });
    f.api.relaySolanaTx.mockRejectedValue(
      new Error("Transaction failed on chain"),
    );
    await f.call({ type: "API_BUILD_TX", body: f.body });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: f.build.requestId,
        unsignedTxBase64: f.build.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: false, error: "Transaction failed on chain" });
    expect(f.api.confirmTx).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });

  it("consumes a build once under concurrent signing requests", async () => {
    const f = await fixture();
    await f.unlock();
    await f.call({ type: "API_BUILD_TX", body: f.body });
    const sign = {
      type: "SIGN_AND_SEND_TX" as const,
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    };
    const results = await Promise.all([f.call(sign), f.call(sign)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(f.api.confirmTx).toHaveBeenCalledOnce();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("rejects JWT ownership and expiry metadata mismatch", async () => {
    const f = await fixture();
    await f.unlock();
    const verified = await f.api.authVerify();
    f.api.authVerify.mockResolvedValue({
      ...verified,
      expiresAt: new Date(
        Date.parse(verified.expiresAt) + 60_000,
      ).toISOString(),
    });
    expect(await f.call({ type: "API_BUILD_TX", body: f.body })).toMatchObject({
      ok: false,
      error: "Invalid authentication token expiry",
    });
    expect(f.api.buildTx).not.toHaveBeenCalled();
    await f.call({ type: "LOCK_WALLET" });
  });
  it("leaves the wallet locked if subscription restoration fails during unlock", async () => {
    const f = await fixture();
    f.deps.loadSubscriptions = async () => {
      throw new Error("storage unavailable");
    };
    expect(await f.unlock()).toMatchObject({ ok: false });
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      ok: true,
      data: { unlocked: false },
    });
  });
  it.each(["short", password])(
    "recovers legacy wallets with the historical password %s",
    async (legacyPassword) => {
      const f = await fixture();
      const salt = webcrypto.getRandomValues(new Uint8Array(16));
      const iv = webcrypto.getRandomValues(new Uint8Array(12));
      const material = await webcrypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(legacyPassword),
        "PBKDF2",
        false,
        ["deriveKey"],
      );
      const key = await webcrypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"],
      );
      const ciphertext = await webcrypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        Buffer.from(f.keypair.secretKey),
      );
      await f.deps.keystore.saveWallet({
        version: 1,
        publicKey: f.wallet,
        ciphertextBase64: Buffer.from(ciphertext).toString("base64"),
        ivBase64: Buffer.from(iv).toString("base64"),
        saltBase64: Buffer.from(salt).toString("base64"),
        iterations: 310000,
        createdAt: new Date().toISOString(),
      });
      expect(
        await f.call({ type: "UNLOCK_WALLET", password: legacyPassword }),
      ).toMatchObject({ ok: true, data: { publicKey: f.wallet } });
      expect((await f.deps.keystore.getWallet())?.aadBound).toBe(
        legacyPassword.length >= 8 ? true : undefined,
      );
      await f.call({ type: "LOCK_WALLET" });
      expect(
        await f.call({ type: "EXPORT_PRIVATE_KEY", password: legacyPassword }),
      ).toMatchObject({ ok: true, data: expect.any(String) });
    },
  );

  it.each([password, "legacy88"])(
    "migrates a dual-chain V2 vault to Solana V3 before unlocking with historical password %s",
    async (legacyPassword) => {
      const f = await fixture();
      const material = { solanaSecretBase58: exportSecretKeyBase58(f.keypair) };
      await f.deps.keystore.saveWallet(
        await legacyV2Vault(
          { ...material, evmPrivateKeyHex: `0x${"11".repeat(32)}` },
          legacyPassword,
          f.wallet,
        ),
      );
      expect(
        await f.call({ type: "UNLOCK_WALLET", password: legacyPassword }),
      ).toMatchObject({ ok: true, data: { publicKey: f.wallet } });
      const migrated = await f.deps.keystore.getWallet();
      expect(migrated).toMatchObject({ version: 3, publicKey: f.wallet });
      expect(migrated).not.toHaveProperty("evmAddress");
      if (!migrated) throw new Error("Missing migrated vault");
      expect(await decryptWalletMaterial(migrated, legacyPassword)).toEqual(
        material,
      );
      expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
        ok: true,
        data: { unlocked: true, publicKey: f.wallet },
      });
      await f.call({ type: "LOCK_WALLET" });
      expect(
        await f.call({ type: "UNLOCK_WALLET", password: legacyPassword }),
      ).toMatchObject({ ok: true });
      await f.call({ type: "LOCK_WALLET" });
    },
  );

  it.each(["wrong password", "tampered metadata"])(
    "does not migrate or unlock V2 after %s",
    async (failure) => {
      const f = await fixture();
      const encrypted = await legacyV2Vault(
        {
          solanaSecretBase58: exportSecretKeyBase58(f.keypair),
          evmPrivateKeyHex: `0x${"11".repeat(32)}`,
        },
        password,
        f.wallet,
      );
      const stored =
        failure === "tampered metadata"
          ? {
              ...encrypted,
              evmAddress: encrypted.evmAddress?.toLowerCase() ?? null,
            }
          : encrypted;
      await f.deps.keystore.saveWallet(stored);
      expect(
        await f.call({
          type: "UNLOCK_WALLET",
          password: failure === "wrong password" ? "Wrong_Vault1!" : password,
        }),
      ).toMatchObject({ ok: false });
      expect(await f.deps.keystore.getWallet()).toEqual(stored);
      expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
        ok: true,
        data: { unlocked: false },
      });
      expect(f.api.authChallenge).not.toHaveBeenCalled();
    },
  );

  it("persists only custom Solana mints and rejects legacy network requests", async () => {
    const f = await fixture();
    expect(
      await f.call({ type: "ADD_CUSTOM_TOKEN", address: f.mint }),
    ).toMatchObject({ ok: true, data: { customTokens: [f.mint] } });
    expect(
      await f.call({ type: "ADD_CUSTOM_TOKEN", address: f.mint }),
    ).toMatchObject({ ok: true, data: { customTokens: [f.mint] } });
    expect(await f.deps.keystore.getPreferences()).toMatchObject({
      customTokens: [f.mint],
    });
    expect(
      await f.service.handle(
        { type: "SET_SELECTED_CHAIN", chain: "ethereum" },
        popup,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.service.handle(
        { type: "ADD_CUSTOM_TOKEN", address: f.mint, chain: "solana" },
        popup,
      ),
    ).toMatchObject({ ok: false });
    expect(
      await f.call({ type: "REMOVE_CUSTOM_TOKEN", address: f.mint }),
    ).toMatchObject({ ok: true, data: { customTokens: [] } });
  });

  it("fails closed and retains the original vault when V3 migration persistence fails", async () => {
    const f = await fixture();
    const legacy = await legacyV2Vault(
      {
        solanaSecretBase58: exportSecretKeyBase58(f.keypair),
        evmPrivateKeyHex: `0x${"11".repeat(32)}`,
      },
      password,
      f.wallet,
    );
    await f.deps.keystore.saveWallet(legacy);
    const save = vi
      .spyOn(f.deps.keystore, "saveWallet")
      .mockRejectedValueOnce(new Error("storage unavailable"));
    try {
      expect(await f.unlock()).toMatchObject({ ok: false });
      expect(await f.deps.keystore.getWallet()).toEqual(legacy);
      expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
        ok: true,
        data: { unlocked: false },
      });
      expect(
        await f.call({ type: "API_BUILD_TX", body: f.body }),
      ).toMatchObject({ ok: false });
      expect(f.api.authChallenge).not.toHaveBeenCalled();
      expect(f.guard.start).not.toHaveBeenCalled();
    } finally {
      save.mockRestore();
    }
  });

  it("refuses an EVM-only legacy vault and never activates signing", async () => {
    const f = await fixture();
    const legacy = await legacyV2Vault(
      { evmPrivateKeyHex: `0x${"11".repeat(32)}` },
      password,
      null,
    );
    await f.deps.keystore.saveWallet(legacy);
    expect(await f.unlock()).toMatchObject({ ok: false });
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      ok: true,
      data: { unlocked: false, publicKey: null },
    });
    expect(await f.deps.keystore.getWallet()).toEqual(legacy);
    expect(f.api.authChallenge).not.toHaveBeenCalled();
  });

  it("enforces single-session HUD tab isolation, tab cleanup, and inactivity auto-lock", async () => {
    const f = await fixture();
    let now = 1_000_000;
    const broadcasts: { unlocked: boolean; activeHudTabId: number | null }[] =
      [];
    const activeTabId: number | null = 10;
    const scheduleAutoLock = vi.fn();
    const clearAutoLock = vi.fn();
    const isolated = new BackgroundService({
      ...f.deps,
      now: () => now,
      getActiveSupportedTabId: async () => activeTabId,
      broadcastSessionState: async (state) => {
        broadcasts.push(state);
      },
      scheduleAutoLock,
      clearAutoLock,
    });
    const call = (
      message: RuntimeRequest,
      sender: typeof popup & { tab?: { id?: number; url?: string } } = popup,
    ) => isolated.handle(message, sender);

    // Locked initially -> content tabs see unlocked: false, hudActive: false
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 10, url: content.url } },
      ),
    ).toMatchObject({
      ok: true,
      data: { unlocked: false, hudActive: false },
    });

    // Unlock activates HUD ONLY on active supported tab 10
    expect((await call({ type: "UNLOCK_WALLET", password })).ok).toBe(true);
    expect(broadcasts.at(-1)).toEqual({
      unlocked: true,
      activeHudTabId: 10,
    });
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 10, url: content.url } },
      ),
    ).toMatchObject({
      ok: true,
      data: { unlocked: true, hudActive: true },
    });
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 11, url: content.url } },
      ),
    ).toMatchObject({
      ok: true,
      data: { unlocked: true, hudActive: false },
    });

    // Switching HUD to tab 11 from popup moves single active HUD to tab 11
    expect(
      (await call({ type: "SET_HUD_ACTIVE", active: true, tabId: 11 })).ok,
    ).toBe(true);
    expect(broadcasts.at(-1)).toEqual({
      unlocked: true,
      activeHudTabId: 11,
    });
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 10, url: content.url } },
      ),
    ).toMatchObject({ ok: true, data: { hudActive: false } });

    // Closing HUD from non-active tab 10 cannot hijack tab 11's active HUD
    expect(
      (
        await call(
          { type: "CLOSE_HUD" },
          { ...content, tab: { id: 10, url: content.url } },
        )
      ).ok,
    ).toBe(true);
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 11, url: content.url } },
      ),
    ).toMatchObject({ ok: true, data: { hudActive: true } });

    // Closing tab 11 or navigating away clears activeHudTabId
    await isolated.onTabRemoved(11);
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 11, url: content.url } },
      ),
    ).toMatchObject({ ok: true, data: { unlocked: true, hudActive: false } });

    // Re-open on tab 12, then navigate away clears and broadcasts
    expect(
      (await call({ type: "SET_HUD_ACTIVE", active: true, tabId: 12 })).ok,
    ).toBe(true);
    await isolated.onTabNavigatedAway(12);
    expect(broadcasts.at(-1)).toEqual({
      unlocked: true,
      activeHudTabId: null,
    });

    // Auto-lock: passive GET_WALLET_STATUS polls do NOT extend the inactivity deadline
    expect(
      (
        await call({
          type: "SAVE_PREFERENCES",
          preferences: {
            slippageBps: 100,
            priorityFeeLamports: 0,
            jitoTipLamports: 0,
            autoLockMinutes: 5,
          },
        })
      ).ok,
    ).toBe(true);
    now += 4 * 60_000;
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 12, url: content.url } },
      ),
    ).toMatchObject({ ok: true, data: { unlocked: true } });
    // After 1 more minute (total 5m since SAVE_PREFERENCES), session auto-locks
    now += 60_000;
    expect(isolated.checkAutoLock()).toBe(true);
    expect(broadcasts.at(-1)).toEqual({
      unlocked: false,
      activeHudTabId: null,
    });
    expect(clearAutoLock).toHaveBeenCalled();
    expect(
      await call(
        { type: "GET_WALLET_STATUS" },
        { ...content, tab: { id: 12, url: content.url } },
      ),
    ).toMatchObject({ ok: true, data: { unlocked: false, hudActive: false } });
  });

  it("allows Starter-tier 65 bps buys and sells while enforcing sell fee cap overrides and tier limits", async () => {
    const f = await fixture();
    await f.unlock();

    // 1. Starter-tier 0.1 SOL buy at 65 bps (650_000 lamports) passes with default preferences
    const buyBody: BuildTxRequest = {
      wallet: f.wallet,
      mint: f.mint,
      side: "buy",
      platform: "axiom",
      amountSol: 0.1,
      slippageBps: 100,
    };
    const buyBuild: BuildTxResponse = {
      ...f.build,
      requestId: "starter-buy-1",
      side: "buy",
      feeBreakdown: {
        ...f.build.feeBreakdown,
        appliedTierCode: "STARTER_65",
        appliedTierBps: 65,
        protocolFeeLamports: "650000",
        treasuryFeeLamports: "650000",
      },
    };
    f.api.buildTx.mockResolvedValueOnce(buyBuild);
    expect(await f.call({ type: "API_BUILD_TX", body: buyBody })).toMatchObject(
      { ok: true },
    );
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: buyBuild.requestId,
        unsignedTxBase64: buyBuild.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: true });

    // 2. Starter-tier sell within default 0.05 SOL (50_000_000) cap succeeds (e.g. ~1 SOL sell = 6_500_000)
    const sellTx = Buffer.from(
      new VersionedTransaction(
        new TransactionMessage({
          payerKey: f.keypair.publicKey,
          recentBlockhash: f.mint,
          instructions: [
            SystemProgram.transfer({
              fromPubkey: f.keypair.publicKey,
              toPubkey: new PublicKey(VELTI_TREASURY_WALLET),
              lamports: 1000,
            }),
          ],
        }).compileToV0Message(),
      ).serialize(),
    ).toString("base64");
    const sellBody: BuildTxRequest = {
      wallet: f.wallet,
      mint: f.mint,
      side: "sell",
      platform: "axiom",
      sellPct: 100,
      slippageBps: 100,
    };
    const normalSell: BuildTxResponse = {
      ...f.build,
      requestId: "starter-sell-1",
      side: "sell",
      unsignedTxBase64: sellTx,
      feeBreakdown: {
        ...f.build.feeBreakdown,
        appliedTierCode: "STARTER_65",
        appliedTierBps: 65,
        protocolFeeLamports: "6500000",
        treasuryFeeLamports: "6500000",
      },
    };
    f.api.buildTx.mockResolvedValueOnce(normalSell);
    await f.call({ type: "API_BUILD_TX", body: sellBody });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: normalSell.requestId,
        unsignedTxBase64: normalSell.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: true });

    // 3. Large sell exceeding default 0.05 SOL cap fails with clear hint, then succeeds once raised
    const largeSell: BuildTxResponse = {
      ...f.build,
      requestId: "starter-sell-large",
      side: "sell",
      unsignedTxBase64: sellTx,
      feeBreakdown: {
        ...f.build.feeBreakdown,
        appliedTierCode: "STARTER_65",
        appliedTierBps: 65,
        protocolFeeLamports: "60000000",
        treasuryFeeLamports: "60000000",
      },
    };
    f.api.buildTx.mockResolvedValueOnce(largeSell);
    await f.call({ type: "API_BUILD_TX", body: sellBody });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: largeSell.requestId,
        unsignedTxBase64: largeSell.unsignedTxBase64,
      }),
    ).toMatchObject({
      ok: false,
      error:
        "Protocol fee exceeds local safety limit. Increase the sell fee limit in the popup if intended.",
    });

    await f.call({
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
        maxSellProtocolFeeLamports: 100_000_000,
      },
    });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: largeSell.requestId,
        unsignedTxBase64: largeSell.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: true });

    // 4. Malicious >65 bps tier rate is rejected on buy
    const inflatedTierBuy: BuildTxResponse = {
      ...f.build,
      requestId: "inflated-tier",
      side: "buy",
      feeBreakdown: {
        ...f.build.feeBreakdown,
        appliedTierBps: 100,
        protocolFeeLamports: "100000",
        treasuryFeeLamports: "100000",
      },
    };
    f.api.buildTx.mockResolvedValueOnce(inflatedTierBuy);
    await f.call({ type: "API_BUILD_TX", body: buyBody });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: inflatedTierBuy.requestId,
        unsignedTxBase64: inflatedTierBuy.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: false });
  });

  it("rejects a compromised build that sends SOL to an unknown attacker address even within amountSol", async () => {
    const f = await fixture();
    expect(await f.unlock()).toMatchObject({ ok: true });
    const attacker = Keypair.generate().publicKey;
    const maliciousTx = Buffer.from(
      new VersionedTransaction(
        new TransactionMessage({
          payerKey: f.keypair.publicKey,
          recentBlockhash: f.mint,
          instructions: [
            SystemProgram.transfer({
              fromPubkey: f.keypair.publicKey,
              toPubkey: attacker,
              lamports: 500,
            }),
          ],
        }).compileToV0Message(),
      ).serialize(),
    ).toString("base64");
    const maliciousBuild: BuildTxResponse = {
      ...f.build,
      requestId: "malicious-dest-build",
      unsignedTxBase64: maliciousTx,
    };
    f.api.buildTx.mockResolvedValueOnce(maliciousBuild);
    await f.call({ type: "API_BUILD_TX", body: f.body });
    const res = await f.call({
      type: "SIGN_AND_SEND_TX",
      requestId: maliciousBuild.requestId,
      unsignedTxBase64: maliciousBuild.unsignedTxBase64,
    });
    expect(res).toMatchObject({ ok: false });
    if (!res.ok)
      expect(res.error).toContain("unexpected system transfer destination");
  });
});
