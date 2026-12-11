// @vitest-environment node

import { Keypair } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createApiClient,
  isRelayTxResponse,
  isTokenAnalysisResponse,
  isWsTicketResponse,
} from "../src/shared/apiClient";
import {
  isGuardServerEvent,
  isRuntimeRequest,
  isSessionStateBroadcast,
} from "../src/shared/messages";
import { analysis, built } from "./uiFixtures";

const wallet = Keypair.generate().publicKey.toBase58();
afterEach(() => vi.unstubAllEnvs());
describe("runtime schemas", () => {
  it.each([
    null,
    [],
    { type: "CREATE_WALLET" },
    { type: "CREATE_WALLET", password: 12 },
    { type: "GET_WALLET_STATUS", injected: true },
    { type: "SIGN_AND_SEND_TX", unsignedTxBase64: "AQ==" },
    { type: "SIGN_AND_SEND_TX", requestId: "x", unsignedTxBase64: "<svg>" },
    {
      type: "SIGN_AND_SEND_TX",
      requestId: "x",
      unsignedTxBase64: "AQ==",
      maxSolOutflowLamports: "-1",
    },
    {
      type: "API_BUILD_TX",
      body: {
        wallet,
        mint: wallet,
        platform: "axiom",
        side: "buy",
        amountSol: Infinity,
        slippageBps: 100,
      },
    },
    {
      type: "API_BUILD_TX",
      body: {
        wallet,
        mint: wallet,
        platform: "axiom",
        side: "sell",
        amountSol: 1,
        sellPct: 100,
        slippageBps: 100,
      },
    },
    { type: "SUBSCRIBE_GUARD", subscription: { type: "SUBSCRIBE_POSITION" } },
    {
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: -1,
        jitoTipLamports: 0,
      },
    },
    { type: "CREATE_WALLET", password: "12345678" },
    { type: "CREATE_WALLET", password: "Password1_" },
    { type: "IMPORT_WALLET", input: "secret", password: "Qwerty123_" },
    { type: "IMPORT_WALLET", input: "secret", password: "Aa1_aaaa" },
    { type: "SET_HUD_ACTIVE", active: "yes" },
    { type: "API_ANALYSIS", mint: wallet, refresh: "yes" },
  ])("rejects malformed or oversized input %#", (value) => {
    expect(isRuntimeRequest(value)).toBe(false);
  });
  it.each([
    { type: "SET_SELECTED_CHAIN", chain: "ethereum" },
    { type: "EXPORT_EVM_KEY", password: "MyVault_2026!" },
    { type: "API_EVM_BUILD_TX", body: {} },
    { type: "SIGN_AND_SEND_EVM_TX", requestId: "removed" },
    { type: "API_CROSSCHAIN_QUOTE", body: {} },
    { type: "API_CROSSCHAIN_BUILD", body: {} },
    { type: "API_CROSSCHAIN_STATUS", orderId: "removed" },
    { type: "SIGN_AND_SEND_CROSSCHAIN", requestId: "removed" },
    { type: "API_ANALYSIS", mint: wallet, chain: "solana" },
    { type: "API_BALANCES", wallet, chain: "solana" },
    { type: "ADD_CUSTOM_TOKEN", address: wallet, chain: "solana" },
    { type: "REMOVE_CUSTOM_TOKEN", address: wallet, chain: "solana" },
    {
      type: "ADD_CUSTOM_TOKEN",
      address: "0x1111111111111111111111111111111111111111",
    },
    {
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
        selectedChain: "solana",
      },
    },
    {
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
        customTokens: { solana: [wallet] },
      },
    },
  ])(
    "rejects removed network messages and legacy preference shapes %#",
    (request) => {
      expect(isRuntimeRequest(request)).toBe(false);
    },
  );
  it.each([
    { type: "API_ANALYSIS", mint: wallet },
    { type: "API_BALANCES", wallet },
    { type: "ADD_CUSTOM_TOKEN", address: wallet },
    { type: "REMOVE_CUSTOM_TOKEN", address: wallet },
    {
      type: "SAVE_PREFERENCES",
      preferences: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
        customTokens: [wallet],
      },
    },
  ])(
    "accepts Solana-only messages and flat token preferences %#",
    (request) => {
      expect(isRuntimeRequest(request)).toBe(true);
    },
  );
  it("accepts known valid messages", () => {
    expect(isRuntimeRequest({ type: "DELETE_WALLET" })).toBe(true);
    expect(isRuntimeRequest({ type: "CLOSE_HUD" })).toBe(true);
    expect(isRuntimeRequest({ type: "TOUCH_ACTIVITY" })).toBe(true);
    expect(
      isRuntimeRequest({ type: "SET_HUD_ACTIVE", active: true, tabId: 7 }),
    ).toBe(true);
    expect(
      isRuntimeRequest({
        type: "CREATE_WALLET",
        password: "MyVault_2026!",
      }),
    ).toBe(true);
    expect(
      isRuntimeRequest({
        type: "UNLOCK_WALLET",
        password: "legacy",
      }),
    ).toBe(true);
    expect(
      isRuntimeRequest({
        type: "API_ANALYSIS",
        mint: wallet,
        refresh: true,
      }),
    ).toBe(true);
    expect(
      isSessionStateBroadcast({
        type: "SESSION_STATE_BROADCAST",
        unlocked: true,
        hudActive: true,
      }),
    ).toBe(true);
    expect(
      isSessionStateBroadcast({
        type: "SESSION_STATE_BROADCAST",
        unlocked: true,
        hudActive: true,
        extra: 1,
      }),
    ).toBe(false);
    expect(
      isRuntimeRequest({
        type: "API_BUILD_TX",
        body: {
          wallet,
          mint: wallet,
          platform: "axiom",
          side: "buy",
          amountSol: 1,
          slippageBps: 100,
        },
      }),
    ).toBe(true);
  });
  it("rejects malformed and unknown server event shapes", () => {
    expect(
      isGuardServerEvent({
        type: "PONG",
        clientTs: 1,
        serverTs: 1,
        extra: true,
      }),
    ).toBe(false);
    expect(
      isGuardServerEvent({
        type: "GUARD_WARNING",
        code: "x",
        message: "test",
        timestamp: "invalid",
      }),
    ).toBe(false);
    expect(isGuardServerEvent({ type: "PONG", clientTs: 1, serverTs: 1 })).toBe(
      true,
    );
  });
});
describe("authenticated API", () => {
  it("sets bearer headers only for authenticated requests", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 200 }),
    );
    const api = createApiClient("https://api.example", fetcher);
    await api.stats(wallet, "jwt");
    await api.health();
    expect(
      new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("Authorization"),
    ).toBe("Bearer jwt");
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).has("Authorization"),
    ).toBe(false);
  });
  it("uses Solana-only analysis and balance URLs while preserving refresh and custom tokens", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(analysis(wallet))),
    );
    const api = createApiClient("https://api.example", fetcher);
    await api.getTokenAnalysis(wallet, true);
    await api.getBalances(wallet, [wallet], "jwt");
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      `https://api.example/api/v1/tokens/${wallet}/analysis?refresh=true`,
    );
    expect(fetcher.mock.calls[1]?.[0]).toBe(
      `https://api.example/api/v1/balances/${wallet}?tokens=${wallet}`,
    );
    expect(
      new Headers(fetcher.mock.calls[0]?.[1]?.headers).has("Authorization"),
    ).toBe(false);
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("Authorization"),
    ).toBe("Bearer jwt");
  });
  it("carries status codes for auth refresh and preserves backend errors", async () => {
    const api = createApiClient(
      "https://api.example",
      async () =>
        new Response(JSON.stringify({ message: "expired" }), { status: 401 }),
    );
    await expect(api.stats(wallet, "jwt")).rejects.toEqual(
      new ApiError(401, "expired"),
    );
  });
  it("rejects arbitrary challenge content and malformed successful responses", async () => {
    const api = createApiClient(
      "https://api.example",
      async () =>
        new Response(
          JSON.stringify({
            wallet,
            nonce: "a".repeat(64),
            message: "sign this",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          }),
        ),
    );
    await expect(api.authChallenge(wallet)).rejects.toThrow(
      "Invalid authentication challenge",
    );
    await expect(
      api.buildTx(
        {
          wallet,
          mint: wallet,
          side: "buy",
          platform: "axiom",
          amountSol: 1,
          slippageBps: 100,
        },
        "jwt",
      ),
    ).rejects.toThrow("Invalid transaction build response");
  });
  it("enforces HTTPS when TLS is explicitly required", () => {
    vi.stubEnv("VITE_REQUIRE_TLS", "true");
    expect(() => createApiClient("http://api.example")).toThrow("HTTPS");
    expect(() => createApiClient("https://api.example")).not.toThrow();
  });
});

describe("Stage 3.2 contract validators", () => {
  const timestamp = new Date().toISOString();
  const subscription = {
    type: "SUBSCRIBE_POSITION",
    wallet,
    mint: wallet,
    platform: "axiom",
    entryPriceUsd: 1,
    positionTokens: "12.5",
    antiRugEnabled: true,
    trailingStopEnabled: true,
    trailingStopPct: 10,
    takeProfitPct: 25,
    tpSellPct: 50,
    stopLossPriceUsd: 0.8,
    emergencySlippageBps: 2000,
    priorityFeeLamports: 100,
    jitoTipLamports: 1000,
    armedExitEnabled: true,
    watchWallets: [wallet],
  };
  it("accepts the complete position contract and mutable protection levels", () => {
    expect(isRuntimeRequest({ type: "SUBSCRIBE_GUARD", subscription })).toBe(
      true,
    );
    expect(
      isRuntimeRequest({
        type: "UPDATE_GUARD_LEVELS",
        subscription: {
          type: "UPDATE_POSITION_LEVELS",
          wallet,
          mint: wallet,
          takeProfitPct: null,
          stopLossPriceUsd: null,
          tpSellPct: 100,
          emergencySlippageBps: 3500,
        },
      }),
    ).toBe(true);
    for (const field of [
      "takeProfitPct",
      "tpSellPct",
      "stopLossPriceUsd",
      "emergencySlippageBps",
      "priorityFeeLamports",
      "jitoTipLamports",
    ]) {
      expect(
        isRuntimeRequest({
          type: "SUBSCRIBE_GUARD",
          subscription: { ...subscription, [field]: -1 },
        }),
      ).toBe(false);
    }
    expect(
      isRuntimeRequest({
        type: "SUBSCRIBE_GUARD",
        subscription: { ...subscription, positionTokens: "NaN" },
      }),
    ).toBe(false);
    expect(
      isRuntimeRequest({
        type: "SUBSCRIBE_GUARD",
        subscription: { ...subscription, watchWallets: ["bad"] },
      }),
    ).toBe(false);
    expect(
      isRuntimeRequest({
        type: "UPDATE_GUARD_LEVELS",
        subscription: {
          type: "UPDATE_POSITION_LEVELS",
          wallet,
          mint: wallet,
          injected: true,
        },
      }),
    ).toBe(false);
  });
  it("validates authentication, prepared exits, fired exits, and protection acknowledgements", () => {
    const prepare = {
      type: "PREPARE_ARMED_EXIT",
      armId: "arm-1",
      wallet,
      mint: wallet,
      platform: "axiom",
      sellPct: 100,
      slippageBps: 2000,
      unsignedTxBase64: built.unsignedTxBase64,
      recentBlockhash: wallet,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      feeBreakdown: built.feeBreakdown,
      timestamp,
    };
    const fire = {
      type: "FIRE_ARMED_EXIT",
      armId: "arm-1",
      alertId: "alert-1",
      wallet,
      mint: wallet,
      platform: "axiom",
      reason: "STOP_LOSS",
      triggerDetail: "test",
      dumpPct: 0,
      currentPriceUsd: 1,
      timestamp,
    };
    for (const event of [
      { type: "AUTH_OK", wallet, timestamp },
      prepare,
      fire,
      {
        type: "LEVELS_UPDATED",
        wallet,
        mint: wallet,
        antiRugEnabled: true,
        trailingStopEnabled: false,
        trailingStopPct: 10,
        tpSellPct: 100,
        emergencySlippageBps: 2000,
        timestamp,
      },
    ]) {
      expect(isGuardServerEvent(event)).toBe(true);
      expect(isGuardServerEvent({ ...event, extra: true })).toBe(false);
    }
    expect(isGuardServerEvent({ ...prepare, sellPct: 50 })).toBe(false);
    expect(isGuardServerEvent({ ...prepare, feeBreakdown: {} })).toBe(false);
    expect(isGuardServerEvent({ ...prepare, expiresAt: "not a date" })).toBe(
      false,
    );
    expect(isGuardServerEvent({ ...fire, armId: "" })).toBe(false);
  });
  it("requires marketCapUsd in price ticks and rejects nonfinite prices", () => {
    const tick = {
      type: "PRICE_TICK",
      wallet,
      mint: wallet,
      priceUsd: 1,
      peakPriceUsd: 1,
      pnlPct: 0,
      devHoldingPct: 0,
      timestamp,
    };
    expect(isGuardServerEvent(tick)).toBe(false);
    expect(isGuardServerEvent({ ...tick, marketCapUsd: 1000 })).toBe(true);
    expect(isGuardServerEvent({ ...tick, marketCapUsd: -1 })).toBe(false);
    expect(
      isGuardServerEvent({ ...tick, marketCapUsd: 1000, priceUsd: Infinity }),
    ).toBe(false);
  });
  it("accepts supported analysis scopes and refuses unsupported response metadata", () => {
    for (const analysisScope of [
      undefined,
      "creation",
      "recent_fallback",
      "metadata_only",
    ]) {
      expect(
        isTokenAnalysisResponse({ ...analysis(wallet), analysisScope }),
      ).toBe(true);
    }
    expect(
      isTokenAnalysisResponse({
        ...analysis(wallet),
        analysisScope: "unbounded",
      }),
    ).toBe(false);
    expect(
      isTokenAnalysisResponse({ ...analysis(wallet), marketCapUsd: NaN }),
    ).toBe(false);
  });
  it("validates dual relay responses and short-lived ticket responses", () => {
    expect(
      isRelayTxResponse({
        txSignature: "2".repeat(88),
        channel: "dual",
        confirmed: true,
        mode: "mock",
        timestamp,
      }),
    ).toBe(true);
    expect(
      isRelayTxResponse({
        txSignature: "2".repeat(88),
        channel: "direct",
        confirmed: true,
        mode: "mock",
        timestamp,
      }),
    ).toBe(false);
    expect(
      isWsTicketResponse({
        ticket: "a".repeat(64),
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
      }),
    ).toBe(true);
    expect(isWsTicketResponse({ ticket: "", expiresAt: "never" })).toBe(false);
  });
});
