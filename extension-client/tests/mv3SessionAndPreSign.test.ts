// @vitest-environment node

import { webcrypto } from "node:crypto";
import { performance } from "node:perf_hooks";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BuildTxRequest,
  BuildTxResponse,
  GuardAutoExitEvent,
  GuardFireArmedExitEvent,
  GuardPrepareArmedExitEvent,
  GuardPriceTickEvent,
  GuardServerEvent,
  GuardSubscribeMessage,
} from "../../shared-contracts/api-types";
import {
  FEE_TIER_CONFIGS,
  PLATFORM_BASE_FEE_BPS,
} from "../../shared-contracts/constants";
import {
  type BackgroundDependencies,
  BackgroundService,
  installBackground,
  POSITIONS_STORAGE_KEY,
  SESSION_STORAGE_KEY,
} from "../src/background";
import { WsGuardClient } from "../src/background/wsGuardClient";
import { apiClient } from "../src/shared/apiClient";
import type { GuardExecution, RuntimeRequest } from "../src/shared/messages";
import * as walletCrypto from "../src/wallet/crypto";
import {
  Keystore,
  PREFERENCES_STORAGE_KEY,
  WALLET_STORAGE_KEY,
} from "../src/wallet/keystore";
import { VELTI_TREASURY_WALLET } from "../src/wallet/txPolicy";
import { health, stats } from "./uiFixtures";

const popup = {
  id: "extension",
  url: "chrome-extension://extension/src/popup/index.html",
};
const password = "Stage32_VaultKey!";
const autoLockAlarm = "axiom_guard_auto_lock";
const watchdogAlarm = "axiom_guard_ws_watchdog";
const services: BackgroundService[] = [];
afterEach(async () => {
  for (const service of services.splice(0))
    await service.handle({ type: "LOCK_WALLET" }, popup);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function transaction(
  payer: PublicKey,
  blockhash: string,
  lamports = 0,
): string {
  return Buffer.from(
    new VersionedTransaction(
      new TransactionMessage({
        payerKey: payer,
        recentBlockhash: blockhash,
        instructions: [
          SystemProgram.transfer({
            fromPubkey: payer,
            toPubkey: new PublicKey(VELTI_TREASURY_WALLET),
            lamports,
          }),
        ],
      }).compileToV0Message(),
    ).serialize(),
  ).toString("base64");
}
async function fixture(
  options: {
    hydrated?: boolean;
    persistedPosition?: boolean;
    solPriceUsd?: number;
  } = {},
) {
  vi.stubGlobal("crypto", webcrypto);
  let now = Date.now();
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const mint = Keypair.generate().publicKey.toBase58();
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
  await keystore.saveWallet(
    await walletCrypto.encryptSecretKey(keypair.secretKey, password),
  );
  await keystore.savePreferences({
    slippageBps: 100,
    priorityFeeLamports: 0,
    jitoTipLamports: 0,
    autoLockMinutes: 15,
  });
  const position: GuardSubscribeMessage = {
    type: "SUBSCRIBE_POSITION",
    wallet,
    mint,
    platform: "axiom",
    entryPriceUsd: 1,
    positionTokens: "10",
    antiRugEnabled: true,
    trailingStopEnabled: false,
    trailingStopPct: 10,
    armedExitEnabled: true,
    emergencySlippageBps: 2000,
  };
  let positions: readonly GuardSubscribeMessage[] = options.persistedPosition
    ? [position]
    : [];
  let session: unknown = options.hydrated
    ? {
        secretKeyBase64: Buffer.from(keypair.secretKey).toString("base64"),
        unlockedAt: now,
        lastActivityAt: now,
        activeHudTabId: 7,
        autoLockMinutes: 15,
      }
    : null;
  const tier = FEE_TIER_CONFIGS[0]!;
  const build: BuildTxResponse = {
    requestId: "stage32-build",
    mint,
    side: "sell",
    platform: "axiom",
    unsignedTxBase64: transaction(keypair.publicKey, mint),
    recentBlockhash: mint,
    estimatedOutAmount: "10",
    priceImpactPct: 0,
    mode: "mock",
    feeBreakdown: {
      appliedTierCode: tier.code,
      appliedTierBps: tier.bps,
      platformBaseFeeBps: PLATFORM_BASE_FEE_BPS.axiom,
      grossVolumeUsd: 10,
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
  const api = {
    ...apiClient,
    health: vi.fn(async () => health),
    getBalances: vi.fn<BackgroundDependencies["api"]["getBalances"]>(
      async () => ({
        chain: "solana",
        wallet,
        nativeSymbol: "SOL",
        totalUsd: 0,
        balances: [],
        updatedAt: new Date(now).toISOString(),
        mode: "mock",
      }),
    ),
    authChallenge: vi.fn(async () => ({
      wallet,
      nonce: "a".repeat(64),
      message: `Velti Auth\nWallet: ${wallet}\nNonce: ${"a".repeat(64)}`,
      expiresAt: new Date(now + 300_000).toISOString(),
    })),
    authVerify: vi.fn(async () => {
      const iat = Math.floor(now / 1000);
      return {
        wallet,
        token: `header.${Buffer.from(JSON.stringify({ sub: wallet, iat, exp: iat + 86_400 })).toString("base64url")}.signature`,
        expiresAt: new Date((iat + 86_400) * 1000).toISOString(),
      };
    }),
    buildTx: vi.fn<BackgroundDependencies["api"]["buildTx"]>(async (body) => ({
      ...build,
      mint: body.mint,
      side: body.side,
      platform: body.platform,
    })),
    relaySolanaTx: vi.fn<BackgroundDependencies["api"]["relaySolanaTx"]>(
      async (body) => ({
        txSignature: walletCrypto.extractFirstSignatureBase58(
          body.signedTxBase64,
        ),
        channel: body.channel ?? "rpc",
        confirmed: true,
        mode: "mock",
        timestamp: new Date(now).toISOString(),
      }),
    ),
    confirmTx: vi.fn<BackgroundDependencies["api"]["confirmTx"]>(
      async (body) => ({
        recorded: true,
        duplicate: false,
        txSignature: body.txSignature,
        stats: { ...stats, wallet },
      }),
    ),
  };
  let onEvent: (event: GuardServerEvent) => void = () => {};
  const guard = {
    start: vi.fn(),
    stop: vi.fn(),
    isConnected: () => true,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    updateLevels: vi.fn(),
    restoreSubscriptions: vi.fn(async () => {}),
    pingOrReconnect: vi.fn(),
  };
  const rpc = { sendRawTransaction: vi.fn(), confirmTransaction: vi.fn() };
  const loadSession = vi.fn(async (): Promise<unknown> => session);
  const saveSession = vi.fn<NonNullable<BackgroundDependencies["saveSession"]>>(
    async (value) => {
      session = structuredClone(value);
    },
  );
  const loadSubscriptions = vi.fn(async (): Promise<unknown> => positions);
  const saveSubscriptions = vi.fn<BackgroundDependencies["saveSubscriptions"]>(
    async (value) => {
      positions = structuredClone(value);
    },
  );
  const broadcast = vi.fn<
    (event: GuardServerEvent, execution?: GuardExecution) => Promise<void>
  >(async () => {});
  const scheduleAutoLock = vi.fn();
  const clearAutoLock = vi.fn();
  const scheduleWatchdog = vi.fn();
  const clearWatchdog = vi.fn();
  const deps: BackgroundDependencies = {
    extensionId: popup.id,
    popupUrl: popup.url,
    keystore,
    api,
    rpc,
    guardFactory: (callback) => {
      onEvent = callback;
      return guard;
    },
    loadSession,
    saveSession,
    loadSubscriptions,
    saveSubscriptions,
    broadcast,
    notify: vi.fn(async () => {}),
    scheduleAutoLock,
    clearAutoLock,
    scheduleWatchdog,
    clearWatchdog,
    getActiveSupportedTabId: async () => 7,
    getSolPriceUsd: () => options.solPriceUsd,
    now: () => now,
  };
  const service = new BackgroundService(deps);
  services.push(service);
  const call = (message: RuntimeRequest) => service.handle(message, popup);
  const fire = (
    overrides: Partial<GuardFireArmedExitEvent> = {},
  ): GuardFireArmedExitEvent => ({
    type: "FIRE_ARMED_EXIT",
    alertId: "fire-1",
    armId: "arm-1",
    wallet,
    mint,
    platform: "axiom",
    reason: "DEV_OR_BUNDLE_DUMP",
    triggerDetail: "test dump",
    dumpPct: 50,
    currentPriceUsd: 0.5,
    timestamp: new Date(now).toISOString(),
    ...overrides,
  });
  const prepare = (
    overrides: Partial<GuardPrepareArmedExitEvent> = {},
  ): GuardPrepareArmedExitEvent => ({
    type: "PREPARE_ARMED_EXIT",
    armId: "arm-1",
    wallet,
    mint,
    platform: "axiom",
    sellPct: 100,
    slippageBps: 2000,
    unsignedTxBase64: build.unsignedTxBase64,
    recentBlockhash: mint,
    expiresAt: new Date(now + 60_000).toISOString(),
    feeBreakdown: build.feeBreakdown,
    timestamp: new Date(now).toISOString(),
    ...overrides,
  });
  const execute = (
    overrides: Partial<GuardAutoExitEvent> = {},
  ): GuardAutoExitEvent => ({
    type: "EXECUTE_AUTO_EXIT",
    alertId: "execute-1",
    wallet,
    mint,
    platform: "axiom",
    reason: "STOP_LOSS",
    triggerDetail: "stop loss crossed",
    dumpPct: 10,
    currentPriceUsd: 0.9,
    sellPct: 100,
    unsignedTxBase64: build.unsignedTxBase64,
    recentBlockhash: mint,
    timestamp: new Date(now).toISOString(),
    ...overrides,
  });
  const tick = (priceUsd: number): GuardPriceTickEvent => ({
    type: "PRICE_TICK",
    wallet,
    mint,
    priceUsd,
    marketCapUsd: 1000,
    peakPriceUsd: 1,
    pnlPct: 0,
    devHoldingPct: 10,
    timestamp: new Date(now).toISOString(),
  });
  const event = (value: GuardServerEvent) => onEvent(value);
  const delivered = async (
    value: GuardServerEvent,
    status?: GuardExecution["status"],
  ) => {
    event(value);
    await vi.waitFor(
      () => {
        const call = broadcast.mock.calls.find(
          ([candidate]) => candidate === value,
        );
        expect(call).toBeDefined();
        if (status) expect(call?.[1]?.status).toBe(status);
      },
      { interval: 1, timeout: 1000 },
    );
  };
  const subscribe = async (value = position) => {
    expect(
      await call({ type: "SUBSCRIBE_GUARD", subscription: value }),
    ).toMatchObject({ ok: true });
  };
  const unlock = async () => {
    expect(await call({ type: "UNLOCK_WALLET", password })).toMatchObject({
      ok: true,
    });
  };
  return {
    service,
    deps,
    call,
    unlock,
    subscribe,
    event,
    delivered,
    prepare,
    fire,
    execute,
    tick,
    keypair,
    wallet,
    mint,
    build,
    position,
    api,
    guard,
    rpc,
    broadcast,
    loadSession,
    saveSession,
    loadSubscriptions,
    saveSubscriptions,
    scheduleAutoLock,
    clearAutoLock,
    scheduleWatchdog,
    clearWatchdog,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
    now: () => now,
    session: () => session,
    positions: () => positions,
  };
}

describe("MV3 session hydration and lock lifecycle", () => {
  it("hydrates once across concurrent cold runtime, alarm, and tab handlers", async () => {
    const f = await fixture({ hydrated: true, persistedPosition: true });
    const hydration = deferred<unknown>();
    f.loadSession.mockImplementation(() => hydration.promise);
    const original = f.session();
    const requests = [
      f.call({ type: "GET_WALLET_STATUS" }),
      f.call({ type: "GET_WALLET_STATUS" }),
      f.service.onAlarm(watchdogAlarm),
      f.service.onTabRemoved(99),
    ];
    await vi.waitFor(() => expect(f.loadSession).toHaveBeenCalledOnce());
    hydration.resolve(original);
    const [status] = await Promise.all(requests);
    expect(status).toMatchObject({
      ok: true,
      data: { unlocked: true, publicKey: f.wallet, activeHudTabId: 7 },
    });
    expect(f.loadSubscriptions).toHaveBeenCalledOnce();
    expect(f.guard.start).toHaveBeenCalledOnce();
    expect(f.guard.subscribe).toHaveBeenCalledExactlyOnceWith(f.position);
    expect(f.scheduleWatchdog).toHaveBeenCalled();
    expect(f.api.authChallenge.mock.calls.length).toBeLessThanOrEqual(1);
  });
  it("persists an unlocked session, restores it after worker replacement, and erases only session secrets on lock", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    expect(f.session()).toMatchObject({
      secretKeyBase64: Buffer.from(f.keypair.secretKey).toString("base64"),
      unlockedAt: f.now(),
      lastActivityAt: f.now(),
      activeHudTabId: 7,
    });
    const resumed = new BackgroundService(f.deps);
    services.push(resumed);
    expect(
      await resumed.handle({ type: "GET_WALLET_STATUS" }, popup),
    ).toMatchObject({ ok: true, data: { unlocked: true } });
    await resumed.handle({ type: "LOCK_WALLET" }, popup);
    expect(f.session()).toBeNull();
    expect(f.positions()).toEqual([f.position]);
    expect(f.clearWatchdog).toHaveBeenCalled();
  });
  it.each([null, {}, { secretKeyBase64: "invalid" }])(
    "fails closed for malformed persisted session %#",
    async (session) => {
      const f = await fixture();
      f.loadSession.mockResolvedValue(session);
      expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
        ok: true,
        data: { unlocked: false },
      });
      expect(f.guard.start).not.toHaveBeenCalled();
    },
  );
  it("pauses inactivity locking until the last of multiple positions is removed and resets the deadline", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const second = {
      ...f.position,
      mint: Keypair.generate().publicKey.toBase58(),
    };
    await f.subscribe(second);
    f.advance(30 * 60_000);
    await f.service.onAlarm(autoLockAlarm);
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      data: { unlocked: true },
    });
    await f.call({
      type: "UNSUBSCRIBE_GUARD",
      subscription: {
        type: "UNSUBSCRIBE_POSITION",
        wallet: f.wallet,
        mint: f.mint,
      },
    });
    f.advance(30 * 60_000);
    expect(f.service.checkAutoLock()).toBe(false);
    await f.call({
      type: "UNSUBSCRIBE_GUARD",
      subscription: {
        type: "UNSUBSCRIBE_POSITION",
        wallet: f.wallet,
        mint: second.mint,
      },
    });
    f.advance(14 * 60_000);
    expect(f.service.checkAutoLock()).toBe(false);
    f.advance(60_000);
    expect(f.service.checkAutoLock()).toBe(true);
    await vi.waitFor(() => expect(f.session()).toBeNull());
  });
  it("enforces the four-hour ceiling even with positions and recent user activity", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    f.advance(4 * 60 * 60_000 - 1);
    expect(await f.call({ type: "TOUCH_ACTIVITY" })).toMatchObject({
      ok: true,
    });
    expect(f.service.checkAutoLock()).toBe(false);
    f.advance(1);
    await f.service.onAlarm(autoLockAlarm);
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      data: { unlocked: false },
    });
    expect(f.session()).toBeNull();
  });
  it("rejects an expired persisted session before restoring signing or WebSocket activity", async () => {
    const f = await fixture({ hydrated: true, persistedPosition: true });
    f.advance(4 * 60 * 60_000);
    await f.service.ensureHydrated();
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      data: { unlocked: false },
    });
    expect(f.guard.start).not.toHaveBeenCalled();
    expect(f.session()).toBeNull();
  });
  it("locks immediately on OS locked while idle alone preserves protection", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    await f.service.onIdleStateChanged("idle");
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      data: { unlocked: true },
    });
    await f.service.onIdleStateChanged("locked");
    expect(await f.call({ type: "GET_WALLET_STATUS" })).toMatchObject({
      data: { unlocked: false },
    });
    expect(f.session()).toBeNull();
    expect(f.guard.stop).toHaveBeenCalled();
  });
  it("uses the watchdog after hydration and does not reconnect a locked session", async () => {
    const f = await fixture({ hydrated: true, persistedPosition: true });
    await f.service.onAlarm(watchdogAlarm);
    expect(f.guard.pingOrReconnect).toHaveBeenCalledOnce();
    await f.call({ type: "LOCK_WALLET" });
    await f.service.onAlarm(watchdogAlarm);
    expect(f.guard.pingOrReconnect).toHaveBeenCalledOnce();
  });
  it("persists HUD tab removal and navigation state for the next worker", async () => {
    const f = await fixture({ hydrated: true });
    await f.service.onTabRemoved(7);
    expect(f.session()).toMatchObject({ activeHudTabId: null });
    await f.call({ type: "SET_HUD_ACTIVE", active: true, tabId: 9 });
    await f.service.onTabNavigatedAway(9);
    expect(f.session()).toMatchObject({ activeHudTabId: null });
  });
  it.each([
    { tokens: "0.99", price: 1, sol: undefined },
    { tokens: "1", price: 1.99, sol: 400 },
  ])(
    "removes a known dust position below the USD or SOL threshold %#",
    async ({ tokens, price, sol }) => {
      const f = await fixture({ solPriceUsd: sol });
      await f.unlock();
      await f.subscribe({ ...f.position, positionTokens: tokens });
      await f.delivered(f.tick(price));
      expect(f.positions()).toEqual([]);
      expect(f.guard.unsubscribe).toHaveBeenCalledWith({
        type: "UNSUBSCRIBE_POSITION",
        wallet: f.wallet,
        mint: f.mint,
      });
      f.advance(15 * 60_000);
      expect(f.service.checkAutoLock()).toBe(true);
    },
  );
  it.each([
    { tokens: undefined, price: 0.001, sol: 100 },
    { tokens: "1", price: 1, sol: undefined },
    { tokens: "1", price: 2, sol: 400 },
  ])(
    "preserves unknown amounts and exact dust boundaries %#",
    async ({ tokens, price, sol }) => {
      const f = await fixture({ solPriceUsd: sol });
      await f.unlock();
      await f.subscribe({ ...f.position, positionTokens: tokens });
      await f.delivered(f.tick(price));
      expect(f.positions()).toHaveLength(1);
      expect(f.guard.unsubscribe).not.toHaveBeenCalled();
    },
  );
});

describe("pre-signed guard exits and backend relaying", () => {
  it("validates and signs PREPARE, then relays identical cached bytes on FIRE in under 150ms without building", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    // PREPARE arrives on an authenticated socket; its session already has a JWT.
    expect(
      await f.call({ type: "API_BALANCES", wallet: f.wallet }),
    ).toMatchObject({ ok: true });
    const sign = vi.spyOn(walletCrypto, "signSerializedVersionedTx");
    await f.delivered(f.prepare());
    expect(sign).toHaveBeenCalledOnce();
    expect(f.api.relaySolanaTx).not.toHaveBeenCalled();
    const signed = sign.mock.results[0]?.value as string;
    expect(signed).toBeTypeOf("string");
    const relayStarted = deferred<number>();
    f.api.relaySolanaTx.mockImplementation(async (body) => {
      relayStarted.resolve(performance.now());
      return {
        txSignature: walletCrypto.extractFirstSignatureBase58(
          body.signedTxBase64,
        ),
        channel: body.channel ?? "rpc",
        confirmed: true,
        mode: "mock",
        timestamp: new Date().toISOString(),
      };
    });
    const started = performance.now();
    const delivered = f.delivered(f.fire(), "signed");
    const elapsed = (await relayStarted.promise) - started;
    await delivered;
    expect(elapsed).toBeLessThan(150);
    expect(sign).toHaveBeenCalledOnce();
    expect(f.api.buildTx).not.toHaveBeenCalled();
    expect(f.api.relaySolanaTx).toHaveBeenCalledExactlyOnceWith(
      {
        wallet: f.wallet,
        signedTxBase64: signed,
        channel: "dual",
        awaitConfirmation: true,
      },
      expect.any(String),
    );
    expect(f.rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(f.rpc.confirmTransaction).not.toHaveBeenCalled();
    expect(f.positions()).toEqual([]);
  });
  it.each(["wrong-payer", "fee-cap", "expired"])(
    "does not cache or sign an unsafe PREPARE (%s)",
    async (failure) => {
      const f = await fixture();
      await f.unlock();
      await f.subscribe();
      const sign = vi.spyOn(walletCrypto, "signSerializedVersionedTx");
      const changes: Partial<GuardPrepareArmedExitEvent> =
        failure === "wrong-payer"
          ? {
              unsignedTxBase64: transaction(
                Keypair.generate().publicKey,
                f.mint,
              ),
            }
          : failure === "fee-cap"
            ? {
                feeBreakdown: {
                  ...f.build.feeBreakdown,
                  protocolFeeLamports: "999999999",
                  treasuryFeeLamports: "999999999",
                },
              }
            : { expiresAt: new Date(f.now() - 1).toISOString() };
      await f.delivered(f.prepare(changes));
      expect(sign).not.toHaveBeenCalled();
      expect(f.api.relaySolanaTx).not.toHaveBeenCalled();
    },
  );
  it("falls back through exactly 2000, 2800, and 3500 bps when an arm is unavailable", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    f.api.buildTx
      .mockRejectedValueOnce(new Error("slippage 2000"))
      .mockRejectedValueOnce(new Error("slippage 2800"));
    await f.delivered(f.fire({ armId: "missing" }), "signed");
    expect(f.api.buildTx.mock.calls.map(([body]) => body.slippageBps)).toEqual([
      2000, 2800, 3500,
    ]);
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();
  });
  it("uses the fallback after an arm expires without relaying the stale signature", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    await f.delivered(f.prepare());
    f.advance(60_001);
    await f.delivered(f.fire(), "signed");
    expect(f.api.buildTx).toHaveBeenCalledOnce();
    expect(f.api.buildTx.mock.calls[0]?.[0].slippageBps).toBe(2000);
  });
  it("uses EXECUTE bytes directly and persists the full position close", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const sign = vi.spyOn(walletCrypto, "signSerializedVersionedTx");
    const event = f.execute();
    await f.delivered(event, "signed");
    expect(sign).toHaveBeenCalledWith(
      event.unsignedTxBase64,
      expect.objectContaining({ publicKey: f.keypair.publicKey }),
    );
    expect(f.api.buildTx).not.toHaveBeenCalled();
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();
    expect(f.positions()).toEqual([]);
    expect(f.saveSubscriptions).toHaveBeenLastCalledWith([]);
    f.event(event);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();
  });
  it("keeps a partial exit subscribed and invalidates the stale token amount", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    await f.delivered(f.execute({ sellPct: 25 }), "signed");
    expect(f.positions()).toHaveLength(1);
    expect(f.positions()[0]?.positionTokens).toBeUndefined();
    await f.delivered(f.tick(0.001));
    expect(f.positions()).toHaveLength(1);
  });
  it("strips takeProfitPct without re-sending SUBSCRIBE_POSITION after partial TAKE_PROFIT", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe({
      ...f.position,
      takeProfitPct: 50,
      tpSellPct: 25,
      positionTokens: "100",
    });
    expect(f.guard.subscribe).toHaveBeenCalledTimes(1);
    await f.delivered(
      f.execute({ reason: "TAKE_PROFIT", sellPct: 25 }),
      "signed",
    );
    expect(f.guard.subscribe).toHaveBeenCalledTimes(1);
    expect(f.positions()).toHaveLength(1);
    expect(f.positions()[0]?.takeProfitPct).toBeUndefined();
    expect(f.positions()[0]?.positionTokens).toBeUndefined();
    expect(f.guard.restoreSubscriptions).toHaveBeenCalledWith(f.positions());
  });
  it("populates omitted fee preferences on SUBSCRIBE_GUARD and enforces upper-bound Jito tip in PREPARE", async () => {
    const f = await fixture();
    await f.unlock();
    await f.deps.keystore.savePreferences({
      slippageBps: 100,
      priorityFeeLamports: 5_000,
      jitoTipLamports: 10_000,
      autoLockMinutes: 15,
    });
    await f.subscribe();
    expect(f.guard.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        priorityFeeLamports: 5_000,
        jitoTipLamports: 10_000,
      }),
    );
    expect(f.positions()[0]).toMatchObject({
      priorityFeeLamports: 5_000,
      jitoTipLamports: 10_000,
    });
    const sign = vi.spyOn(walletCrypto, "signSerializedVersionedTx");
    // Tip above approved limit must still be rejected.
    await f.delivered(
      f.prepare({
        armId: "arm-over-tip",
        feeBreakdown: {
          ...f.build.feeBreakdown,
          jitoTipLamports: "10001",
        },
      }),
    );
    expect(sign).not.toHaveBeenCalled();
    // Tip below approved limit (e.g. "0") is permitted under upper-bound check.
    await f.delivered(
      f.prepare({
        armId: "arm-zero-tip",
        feeBreakdown: {
          ...f.build.feeBreakdown,
          jitoTipLamports: "0",
        },
      }),
    );
    expect(sign).toHaveBeenCalledOnce();
    await f.delivered(f.fire({ armId: "arm-zero-tip" }), "signed");
    expect(f.api.buildTx).not.toHaveBeenCalled();
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();
  });
  it("uses the emergency slippage ladder when rebuilding emergency EXECUTE_AUTO_EXIT events but not TAKE_PROFIT", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    f.api.buildTx
      .mockRejectedValueOnce(new Error("slippage 2000"))
      .mockRejectedValueOnce(new Error("slippage 2800"));
    await f.delivered(
      f.execute({
        alertId: "emergency-rebuild",
        reason: "DEV_OR_BUNDLE_DUMP",
        timestamp: new Date(f.now() - 120_000).toISOString(),
      }),
      "signed",
    );
    expect(f.api.buildTx.mock.calls.map(([body]) => body.slippageBps)).toEqual([
      2000, 2800, 3500,
    ]);

    f.api.buildTx.mockClear();
    await f.subscribe({ ...f.position, takeProfitPct: 50, tpSellPct: 25 });
    await f.delivered(
      f.execute({
        alertId: "tp-rebuild",
        reason: "TAKE_PROFIT",
        sellPct: 25,
        timestamp: new Date(f.now() - 120_000).toISOString(),
      }),
      "signed",
    );
    expect(f.api.buildTx.mock.calls.map(([body]) => body.slippageBps)).toEqual([
      100,
    ]);
  });
  it("serializes concurrent exits for the same mint while allowing another mint to relay", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const secondMint = Keypair.generate().publicKey.toBase58();
    await f.subscribe({ ...f.position, mint: secondMint });
    const held =
      deferred<
        Awaited<ReturnType<BackgroundDependencies["api"]["relaySolanaTx"]>>
      >();
    f.api.relaySolanaTx.mockImplementationOnce(() => held.promise);
    f.event(f.execute());
    await vi.waitFor(() =>
      expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(1),
    );
    f.event(f.execute({ alertId: "same-mint-duplicate" }));
    await f.delivered(
      f.execute({ alertId: "second-mint", mint: secondMint }),
      "signed",
    );
    expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(2);
    const first = f.api.relaySolanaTx.mock.calls[0]![0];
    held.resolve({
      txSignature: walletCrypto.extractFirstSignatureBase58(
        first.signedTxBase64,
      ),
      channel: first.channel ?? "rpc",
      confirmed: true,
      mode: "mock",
      timestamp: new Date(f.now()).toISOString(),
    });
    await vi.waitFor(() => expect(f.positions()).toEqual([]));
    expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(2);
  });
  it("uses dual backend relaying for a manual trade with an approved Jito tip", async () => {
    const f = await fixture();
    await f.unlock();
    const body: BuildTxRequest = {
      wallet: f.wallet,
      mint: f.mint,
      side: "sell",
      platform: "axiom",
      sellPct: 100,
      slippageBps: 100,
      jitoTipLamports: 1000,
    };
    f.api.buildTx.mockResolvedValue({
      ...f.build,
      feeBreakdown: { ...f.build.feeBreakdown, jitoTipLamports: "1000" },
    });
    expect(await f.call({ type: "API_BUILD_TX", body })).toMatchObject({
      ok: true,
    });
    expect(
      await f.call({
        type: "SIGN_AND_SEND_TX",
        requestId: f.build.requestId,
        unsignedTxBase64: f.build.unsignedTxBase64,
      }),
    ).toMatchObject({ ok: true });
    expect(f.api.relaySolanaTx).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "dual", awaitConfirmation: true }),
      expect.any(String),
    );
    expect(f.rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(f.rpc.confirmTransaction).not.toHaveBeenCalled();
  });
  it("persists protection level updates and forwards only the authenticated position", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const subscription = {
      type: "UPDATE_POSITION_LEVELS" as const,
      wallet: f.wallet,
      mint: f.mint,
      takeProfitPct: 30,
      stopLossPriceUsd: 0.8,
      tpSellPct: 50,
    };
    expect(
      await f.call({ type: "UPDATE_GUARD_LEVELS", subscription }),
    ).toMatchObject({ ok: true });
    expect(f.guard.updateLevels).toHaveBeenCalledWith(subscription);
    expect(f.positions()[0]).toMatchObject({
      takeProfitPct: 30,
      stopLossPriceUsd: 0.8,
      tpSellPct: 50,
    });
    expect(
      await f.call({
        type: "UPDATE_GUARD_LEVELS",
        subscription: { ...subscription, wallet: f.mint },
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("relay failure and session races", () => {
  it("falls back through the emergency ladder when relaying the cached signature fails", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    await f.delivered(f.prepare());
    f.api.relaySolanaTx.mockRejectedValueOnce(new Error("Blockhash not found"));
    f.api.buildTx
      .mockRejectedValueOnce(new Error("slippage 2000"))
      .mockRejectedValueOnce(new Error("slippage 2800"));
    await f.delivered(f.fire(), "signed");
    expect(f.api.buildTx.mock.calls.map(([body]) => body.slippageBps)).toEqual([
      2000, 2800, 3500,
    ]);
    expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(2);
    expect(f.api.confirmTx).toHaveBeenCalledOnce();
    expect(f.positions()).toEqual([]);
  });
  it("prevents a WebSocket exit from racing a manual sell for the same mint", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const body: BuildTxRequest = {
      wallet: f.wallet,
      mint: f.mint,
      platform: "axiom",
      side: "sell",
      sellPct: 100,
      slippageBps: 100,
    };
    expect(await f.call({ type: "API_BUILD_TX", body })).toMatchObject({
      ok: true,
    });
    const pending =
      deferred<
        Awaited<ReturnType<BackgroundDependencies["api"]["relaySolanaTx"]>>
      >();
    f.api.relaySolanaTx.mockImplementation(() => pending.promise);
    const manual = f.call({
      type: "SIGN_AND_SEND_TX",
      requestId: f.build.requestId,
      unsignedTxBase64: f.build.unsignedTxBase64,
    });
    await vi.waitFor(() => expect(f.api.relaySolanaTx).toHaveBeenCalledOnce());
    await f.delivered(f.execute(), "failed");
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();
    expect(f.api.buildTx).toHaveBeenCalledOnce();
    const request = f.api.relaySolanaTx.mock.calls[0]![0];
    pending.resolve({
      txSignature: walletCrypto.extractFirstSignatureBase58(
        request.signedTxBase64,
      ),
      mode: "mock",
      channel: request.channel ?? "rpc",
      confirmed: true,
      timestamp: new Date().toISOString(),
    });
    expect(await manual).toMatchObject({ ok: true });
    expect(f.positions()).toEqual([]);
  });
  it("rebuilds a supplied EXECUTE transaction after definitive blockhash expiration", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    f.api.relaySolanaTx.mockRejectedValueOnce(new Error("Blockhash not found"));
    await f.delivered(f.execute(), "signed");
    expect(f.api.buildTx).toHaveBeenCalledOnce();
    expect(f.api.relaySolanaTx).toHaveBeenCalledTimes(2);
    expect(f.positions()).toEqual([]);
  });
  it.each(["signature", "mode"])(
    "rejects a relay %s mismatch before confirmation or position closure",
    async (mismatch) => {
      const f = await fixture();
      await f.unlock();
      await f.subscribe();
      f.api.relaySolanaTx.mockImplementation(async (body) => ({
        txSignature:
          mismatch === "signature"
            ? "2".repeat(88)
            : walletCrypto.extractFirstSignatureBase58(body.signedTxBase64),
        mode: mismatch === "mode" ? "live" : "mock",
        channel: body.channel ?? "rpc",
        confirmed: true,
        timestamp: new Date().toISOString(),
      }));
      await f.delivered(f.execute(), "failed");
      expect(f.api.confirmTx).not.toHaveBeenCalled();
      expect(f.positions()).toEqual([f.position]);
      expect(f.rpc.sendRawTransaction).not.toHaveBeenCalled();
    },
  );
  it("does not sign a PREPARE that finishes after locking", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const pending = deferred<typeof health>();
    f.api.health.mockImplementation(() => pending.promise);
    const sign = vi.spyOn(walletCrypto, "signSerializedVersionedTx");
    const candidate = f.prepare();
    f.event(candidate);
    await vi.waitFor(() => expect(f.api.health).toHaveBeenCalledOnce());
    await f.call({ type: "LOCK_WALLET" });
    pending.resolve(health);
    await vi.waitFor(() =>
      expect(f.broadcast).toHaveBeenCalledWith(candidate, undefined),
    );
    expect(sign).not.toHaveBeenCalled();
    expect(f.api.relaySolanaTx).not.toHaveBeenCalled();
  });
  it("does not close a position when a submitted relay resolves after locking", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const pending =
      deferred<
        Awaited<ReturnType<BackgroundDependencies["api"]["relaySolanaTx"]>>
      >();
    f.api.relaySolanaTx.mockImplementation(() => pending.promise);
    const event = f.execute();
    f.event(event);
    await vi.waitFor(() => expect(f.api.relaySolanaTx).toHaveBeenCalledOnce());
    const request = f.api.relaySolanaTx.mock.calls[0]![0];
    await f.call({ type: "LOCK_WALLET" });
    pending.resolve({
      txSignature: walletCrypto.extractFirstSignatureBase58(
        request.signedTxBase64,
      ),
      mode: "mock",
      channel: request.channel ?? "rpc",
      confirmed: true,
      timestamp: new Date().toISOString(),
    });
    await vi.waitFor(() =>
      expect(f.broadcast).toHaveBeenCalledWith(
        event,
        expect.objectContaining({ status: "locked" }),
      ),
    );
    expect(f.positions()).toEqual([f.position]);
    expect(f.api.confirmTx).not.toHaveBeenCalled();
  });
  it("erases the armed transaction on lock and rebuilds after a fresh unlock", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    await f.delivered(f.prepare());
    expect(JSON.stringify(f.session())).not.toContain(f.build.unsignedTxBase64);
    await f.call({ type: "LOCK_WALLET" });
    await f.unlock();
    await f.delivered(f.fire(), "signed");
    expect(f.api.buildTx).toHaveBeenCalledOnce();
  });
});

describe("browser lifecycle installation", () => {
  it("restricts session access before reading secrets and wires watchdog, idle, and tab events", async () => {
    const f = await fixture({ hydrated: true, persistedPosition: true });
    const access = deferred<void>();
    const stored: Record<string, unknown> = {
      [SESSION_STORAGE_KEY]: f.session(),
      [POSITIONS_STORAGE_KEY]: [f.position],
    };
    const local: Record<string, unknown> = {
      [WALLET_STORAGE_KEY]: await f.deps.keystore.getWallet(),
      [PREFERENCES_STORAGE_KEY]: await f.deps.keystore.getPreferences(),
    };
    const session = {
      setAccessLevel: vi.fn(() => access.promise),
      get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(stored, value);
      }),
      remove: vi.fn(async (key: string) => {
        delete stored[key];
      }),
    };
    const alarmListener =
      vi.fn<(handler: (alarm: { name: string }) => void) => void>();
    const idleListener = vi.fn<(handler: (state: string) => void) => void>();
    const removedListener = vi.fn<(handler: (tab: number) => void) => void>();
    const updatedListener =
      vi.fn<
        (
          handler: (
            id: number,
            change: { status?: string; url?: string },
            tab: { url?: string },
          ) => void,
        ) => void
      >();
    const createAlarm = vi.fn();
    const clearAlarm = vi.fn(async () => true);
    vi.spyOn(WsGuardClient.prototype, "start").mockImplementation(() => {});
    vi.stubGlobal("chrome", {
      runtime: {
        id: popup.id,
        getURL: (path: string) => `chrome-extension://${popup.id}/${path}`,
        onMessage: { addListener: vi.fn() },
      },
      storage: {
        session,
        local: { get: async (key: string) => ({ [key]: local[key] }) },
      },
      alarms: {
        create: createAlarm,
        clear: clearAlarm,
        onAlarm: { addListener: alarmListener },
      },
      idle: { onStateChanged: { addListener: idleListener } },
      tabs: {
        query: async () => [],
        sendMessage: vi.fn(),
        onRemoved: { addListener: removedListener },
        onUpdated: { addListener: updatedListener },
      },
    });
    const service = installBackground();
    services.push(service);
    const hydrated = service.ensureHydrated();
    expect(session.setAccessLevel).toHaveBeenCalledExactlyOnceWith({
      accessLevel: "TRUSTED_CONTEXTS",
    });
    expect(session.get).not.toHaveBeenCalledWith(SESSION_STORAGE_KEY);
    access.resolve();
    await hydrated;
    expect(createAlarm).toHaveBeenCalledWith(watchdogAlarm, {
      periodInMinutes: 0.5,
    });
    const alarm = vi.spyOn(service, "onAlarm").mockResolvedValue();
    const removed = vi.spyOn(service, "onTabRemoved").mockResolvedValue();
    const navigated = vi
      .spyOn(service, "onTabNavigatedAway")
      .mockResolvedValue();
    alarmListener.mock.calls[0]![0]({ name: watchdogAlarm });
    removedListener.mock.calls[0]![0](7);
    updatedListener.mock.calls[0]![0](
      7,
      { status: "loading" },
      { url: "https://example.com" },
    );
    expect(alarm).toHaveBeenCalledWith(watchdogAlarm);
    expect(removed).toHaveBeenCalledWith(7);
    expect(navigated).toHaveBeenCalledWith(7);
    idleListener.mock.calls[0]![0]("locked");
    await vi.waitFor(() =>
      expect(session.remove).toHaveBeenCalledWith(SESSION_STORAGE_KEY),
    );
    expect(clearAlarm).toHaveBeenCalledWith(watchdogAlarm);
    expect(stored[POSITIONS_STORAGE_KEY]).toEqual([f.position]);
  });

  it("allows direct EXECUTE_AUTO_EXIT referrer fee split via feeBreakdown and falls back on fee mismatch", async () => {
    const f = await fixture();
    await f.unlock();
    await f.subscribe();
    const referrer = Keypair.generate().publicKey;
    const blockhash = Keypair.generate().publicKey.toBase58();
    const txWithReferrer = Buffer.from(
      new VersionedTransaction(
        new TransactionMessage({
          payerKey: f.keypair.publicKey,
          recentBlockhash: blockhash,
          instructions: [
            SystemProgram.transfer({
              fromPubkey: f.keypair.publicKey,
              toPubkey: new PublicKey(VELTI_TREASURY_WALLET),
              lamports: 650,
            }),
            SystemProgram.transfer({
              fromPubkey: f.keypair.publicKey,
              toPubkey: referrer,
              lamports: 350,
            }),
          ],
        }).compileToV0Message(),
      ).serialize(),
    ).toString("base64");

    await f.delivered(
      f.execute({
        alertId: "direct-referrer-ok",
        unsignedTxBase64: txWithReferrer,
        recentBlockhash: blockhash,
        feeBreakdown: {
          ...f.build.feeBreakdown,
          protocolFeeLamports: "1000",
          treasuryFeeLamports: "650",
          referrerWallet: referrer.toBase58(),
          referrerFeeLamports: "350",
          referrerSharePct: 35,
          jitoTipLamports: "0",
        },
      }),
      "signed",
    );
    expect(f.api.buildTx).not.toHaveBeenCalled();
    expect(f.api.relaySolanaTx).toHaveBeenCalledOnce();

    // Tampered tier bps in feeBreakdown must reject direct tx and fall back to liveExit rebuild.
    f.api.buildTx.mockClear();
    await f.subscribe();
    await f.delivered(
      f.execute({
        alertId: "direct-referrer-tampered",
        unsignedTxBase64: txWithReferrer,
        recentBlockhash: blockhash,
        feeBreakdown: {
          ...f.build.feeBreakdown,
          appliedTierBps: 999,
          protocolFeeLamports: "1000",
          treasuryFeeLamports: "650",
          referrerWallet: referrer.toBase58(),
          referrerFeeLamports: "350",
          referrerSharePct: 35,
          jitoTipLamports: "0",
        },
      }),
      "signed",
    );
    expect(f.api.buildTx).toHaveBeenCalledOnce();
  });
});
