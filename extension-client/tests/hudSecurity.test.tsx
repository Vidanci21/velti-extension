import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axiomAdapter } from "../src/adapters/axiomAdapter";
import { pumpfunAdapter } from "../src/adapters/pumpfunAdapter";
import {
  createHudRuntime,
  type HudRuntimeController,
} from "../src/content/hudRuntime";
import { createContentBootstrap } from "../src/content/index";
import {
  type HudRuntimeBroadcast,
  type HudRuntimeRequest,
  sendHudMessage,
} from "../src/shared/hudProtocol";
import * as fixtures from "./uiFixtures";

vi.mock("../src/shared/hudProtocol", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/shared/hudProtocol")>()),
  sendHudMessage: vi.fn(),
}));

const listeners = new Set<
  (message: unknown, sender: chrome.runtime.MessageSender) => void
>();
const dispatchBroadcast = (
  message: unknown,
  senderInfo: chrome.runtime.MessageSender,
) => {
  for (const cb of [...listeners]) cb(message, senderInfo);
};

let handler: (message: HudRuntimeRequest) => Promise<unknown>;
let runtime: HudRuntimeController | null = null;
const sender: chrome.runtime.MessageSender = { id: "extension-test" };

const messages = () =>
  vi.mocked(sendHudMessage).mock.calls.map(([message]) => message);

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mountHud(
  mint: string | null = fixtures.mintA,
  adapter = axiomAdapter,
  debounceMs = 0,
): Promise<HudRuntimeController> {
  runtime?.destroy();
  runtime = createHudRuntime({ adapter, initialMint: mint, debounceMs });
  await flushMicrotasks();
  return runtime;
}

async function click(shadowRoot: ShadowRoot, label: string): Promise<void> {
  const button = Array.from(shadowRoot.querySelectorAll("button")).find(
    (node) =>
      node.textContent?.trim() === label ||
      node.getAttribute("aria-label") === label,
  );
  expect(button, label).toBeDefined();
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await flushMicrotasks();
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  listeners.clear();
  vi.stubGlobal("chrome", {
    runtime: {
      id: sender.id,
      onMessage: {
        addListener: (
          cb: (message: unknown, sender: chrome.runtime.MessageSender) => void,
        ) => listeners.add(cb),
        removeListener: (
          cb: (message: unknown, sender: chrome.runtime.MessageSender) => void,
        ) => listeners.delete(cb),
      },
    },
  });
  handler = async (message) => {
    switch (message.type) {
      case "GET_WALLET_STATUS":
        return fixtures.status;
      case "GET_PREFERENCES":
        return fixtures.preferences;
      case "API_STATS":
        return fixtures.stats;
      case "API_ANALYSIS":
        return fixtures.analysis(message.mint);
      case "API_BUILD_TX":
        return fixtures.built;
      case "SIGN_AND_SEND_TX":
        return {
          signature: "signature",
          signedTxBase64: "signed",
          mode: "mock",
        };
      default:
        return undefined;
    }
  };
  vi.mocked(sendHudMessage)
    .mockReset()
    .mockImplementation(
      <T,>(message: HudRuntimeRequest) => handler(message) as Promise<T>,
    );
});

afterEach(() => {
  runtime?.destroy();
  runtime = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Vanilla TS Closed Shadow DOM HUD security & Tactical Rail", () => {
  it("mounts closed Shadow DOM, runs Free Bundle X-Ray unauthenticated, and never subscribes on visit", async () => {
    const oldHandler = handler;
    handler = (m) =>
      m.type === "GET_WALLET_STATUS"
        ? Promise.resolve({
            ...fixtures.status,
            exists: false,
            unlocked: false,
            publicKey: null,
          })
        : oldHandler(m);

    const hud = await mountHud(fixtures.mintA, axiomAdapter, 600);
    const host = document.getElementById("axiom-guard-shadow-host");
    expect(host).not.toBeNull();

    expect(host?.shadowRoot).toBeNull();

    expect(messages().filter((m) => m.type === "API_ANALYSIS")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(600);
    await flushMicrotasks();
    expect(messages().filter((m) => m.type === "API_ANALYSIS")).toHaveLength(1);
    expect(hud.getShadowRoot().textContent).toContain("LOW RISK");
    expect(messages().filter((m) => m.type === "SUBSCRIBE_GUARD")).toHaveLength(
      0,
    );
  });

  it("toggles Anti-Rug opt-in once, stays silent across 8s poll, and unsubscribes cleanly", async () => {
    const hud = await mountHud();
    const sr = hud.getShadowRoot();
    expect(
      sr
        .querySelector('[aria-label="Anti-Rug Guard"]')
        ?.getAttribute("aria-checked"),
    ).toBe("false");

    await click(sr, "Anti-Rug Guard");
    const subs = messages().filter((m) => m.type === "SUBSCRIBE_GUARD");
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({
      subscription: {
        mint: fixtures.mintA,
        antiRugEnabled: true,
        slippageBps: 123,
      },
    });
    expect(
      subs[0] &&
        "subscription" in subs[0] &&
        "takeProfitPct" in subs[0].subscription,
    ).toBe(false);

    await vi.advanceTimersByTimeAsync(8000);
    await flushMicrotasks();
    expect(messages().filter((m) => m.type === "SUBSCRIBE_GUARD")).toHaveLength(
      1,
    );

    await click(sr, "Anti-Rug Guard");
    expect(
      messages().filter((m) => m.type === "UNSUBSCRIBE_GUARD"),
    ).toHaveLength(1);
  });

  it("requires explicit protection opt-in for each newly visited mint and rejects stale analyses", async () => {
    let resolveA: (v: unknown) => void = () => {};
    const oldHandler = handler;
    handler = (m) =>
      m.type === "API_ANALYSIS" && m.mint === fixtures.mintA
        ? new Promise((r) => {
            resolveA = r;
          })
        : oldHandler(m);

    const hud = await mountHud(fixtures.mintA);
    hud.setMint(fixtures.mintB);
    await flushMicrotasks();
    expect(hud.getShadowRoot().textContent).toContain("TOKEN");

    resolveA(fixtures.analysis(fixtures.mintA, "STALE_MINT_A"));
    await flushMicrotasks();
    expect(hud.getShadowRoot().textContent).not.toContain("STALE_MINT_A");

    await click(hud.getShadowRoot(), "Anti-Rug Guard");
    expect(messages().filter((m) => m.type === "SUBSCRIBE_GUARD")).toHaveLength(
      1,
    );
    hud.setMint(fixtures.mintA);
    await flushMicrotasks();
    expect(
      hud
        .getShadowRoot()
        .querySelector('[aria-label="Anti-Rug Guard"]')
        ?.getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("proxies buys with saved preferences and discards SIGN_AND_SEND_TX if mint changes mid-build", async () => {
    let finishBuild: (v: unknown) => void = () => {};
    const oldHandler = handler;
    handler = (m) =>
      m.type === "API_BUILD_TX"
        ? new Promise((r) => {
            finishBuild = r;
          })
        : oldHandler(m);

    const hud = await mountHud(fixtures.mintA);
    await click(hud.getShadowRoot(), "Buy 0.1 SOL");
    hud.setMint(fixtures.mintB);
    finishBuild(fixtures.built);
    await flushMicrotasks();
    expect(
      messages().filter((m) => m.type === "SIGN_AND_SEND_TX"),
    ).toHaveLength(0);
  });

  it("hides mock rug simulation in live mode, supports Alt+G collapse, and pauses polling when hidden/collapsed", async () => {
    const oldHandler = handler;
    handler = (m) =>
      m.type === "API_ANALYSIS"
        ? Promise.resolve({ ...fixtures.analysis(m.mint), mode: "live" })
        : oldHandler(m);

    const hud = await mountHud();
    const sr = hud.getShadowRoot();
    expect(sr.textContent).not.toContain("Test Rug Alert");

    const count = messages().length;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    await vi.advanceTimersByTimeAsync(16000);
    await flushMicrotasks();
    expect(messages()).toHaveLength(count);

    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", altKey: true }),
    );
    await flushMicrotasks();
    expect(sr.textContent).toContain("Open");
    await vi.advanceTimersByTimeAsync(16000);
    await flushMicrotasks();
    expect(messages()).toHaveLength(count);
  });

  it.each(["locked", "failed", "signed"] as const)(
    "renders %s guard execution accurately and rejects forged senders or wrong mints",
    async (status) => {
      const hud = await mountHud();
      const sr = hud.getShadowRoot();
      const event: HudRuntimeBroadcast = {
        type: "GUARD_EVENT_BROADCAST",
        event: {
          type: "EXECUTE_AUTO_EXIT",
          alertId: "alert",
          wallet: fixtures.wallet,
          mint: fixtures.mintA,
          platform: "axiom",
          reason: "SIMULATED_RUG",
          triggerDetail: "test",
          dumpPct: 32,
          currentPriceUsd: 1,
          sellPct: 100,
          unsignedTxBase64: "AA==",
          recentBlockhash: fixtures.wallet,
          timestamp: new Date().toISOString(),
        },
        execution: {
          status,
          mode: "mock",
          error: status === "signed" ? undefined : "Wallet unavailable",
          signature: status === "signed" ? "sig" : undefined,
        },
      };

      dispatchBroadcast(event, { id: "forged" });
      expect(sr.textContent).not.toContain("EXECUTE_AUTO_EXIT");

      dispatchBroadcast(
        { ...event, event: { ...event.event, mint: fixtures.mintB } },
        sender,
      );
      expect(sr.textContent).not.toContain("EXECUTE_AUTO_EXIT");

      dispatchBroadcast(event, sender);
      expect(sr.textContent).toContain(
        status === "signed"
          ? "Auto-Exit Signed"
          : status === "locked"
            ? "Auto-Exit Locked"
            : "Auto-Exit Failed",
      );
      if (status !== "signed") {
        expect(sr.textContent).not.toContain("Signed 100%");
      }
    },
  );

  it("anchors Tactical Rail on Priority Tier chart bounds, dispatches UPDATE_GUARD_LEVELS, and falls back inline on Coverage Tier", async () => {
    const chartEl = document.createElement("div");
    chartEl.setAttribute("data-testid", "chart-container");
    chartEl.getBoundingClientRect = () =>
      ({
        top: 80,
        left: 100,
        width: 600,
        height: 400,
        right: 700,
        bottom: 480,
        x: 100,
        y: 80,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(chartEl);

    const hud = await mountHud(fixtures.mintA, axiomAdapter, 0);
    const sr = hud.getShadowRoot();
    await click(sr, "Anti-Rug Guard");

    const tpHandle = sr.querySelector<HTMLButtonElement>(
      '[data-rail-handle="tp"]',
    );
    expect(tpHandle).not.toBeNull();
    expect(
      sr.querySelector('[data-testid="inline-level-fallback"]'),
    ).toBeNull();

    tpHandle?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
    await flushMicrotasks();
    expect(messages()).toContainEqual(
      expect.objectContaining({
        type: "UPDATE_GUARD_LEVELS",
        subscription: expect.objectContaining({
          type: "UPDATE_POSITION_LEVELS",
          mint: fixtures.mintA,
          takeProfitPct: 55,
        }),
      }),
    );

    const padre = (await import("../src/adapters")).resolveAdapter(
      "https://trade.padre.gg/trade/solana/test",
    )!;
    const padreHud = await mountHud(fixtures.mintA, padre, 0);
    const padreSr = padreHud.getShadowRoot();
    expect(padreSr.querySelector('[data-rail-handle="tp"]')).not.toBeNull();
    expect(padreSr.querySelector('[data-rail-handle="entry"]')).not.toBeNull();
    expect(padreSr.querySelector('[data-rail-handle="stop"]')).not.toBeNull();
    expect(padreSr.textContent).toContain("TP +50%");
    expect(padreSr.textContent).toContain("STOP -15%");

    chartEl.remove();
    const covHud = await mountHud(fixtures.mintA, pumpfunAdapter, 0);
    expect(
      covHud
        .getShadowRoot()
        .querySelector('[data-testid="inline-level-fallback"]'),
    ).not.toBeNull();
  });

  it("2-stage bootstrap loads 0 KB HUD runtime on non-token pages and loads lazily on SESSION_STATE_BROADCAST", async () => {
    const oldHandler = handler;
    handler = (m) =>
      m.type === "GET_WALLET_STATUS"
        ? Promise.resolve({
            ...fixtures.status,
            unlocked: false,
            hudActive: false,
          })
        : oldHandler(m);

    const runtimeMod = await import("../src/content/hudRuntime");
    const loadRuntime = vi.fn(() => Promise.resolve(runtimeMod));
    const boot = createContentBootstrap({
      adapter: axiomAdapter,
      loadRuntime,
      debounceMs: 0,
    });
    await flushMicrotasks();

    expect(boot.isRuntimeLoaded()).toBe(false);
    expect(loadRuntime).not.toHaveBeenCalled();

    dispatchBroadcast(
      { type: "SESSION_STATE_BROADCAST", unlocked: true, hudActive: true },
      sender,
    );
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(loadRuntime).toHaveBeenCalledTimes(1);
    expect(boot.isRuntimeLoaded()).toBe(true);

    boot.destroy();
  });

  it("dynamically moves rail lines with live chart axis pan/zoom (price & mcap) and blocks ghost PnL / 0-balance sell", async () => {
    const chartEl = document.createElement("div");
    chartEl.setAttribute("data-testid", "chart-container");
    chartEl.getBoundingClientRect = () =>
      ({
        top: 100,
        left: 50,
        width: 800,
        height: 400,
        right: 850,
        bottom: 500,
        x: 50,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(chartEl);

    const oldHandler = handler;
    handler = (m) =>
      m.type === "GET_TOKEN_POSITION"
        ? Promise.resolve({ sol: 0, token: 0, tokenUsd: 0 })
        : oldHandler(m);

    const hud = await mountHud(fixtures.mintA, axiomAdapter, 0);
    const sr = hud.getShadowRoot();
    const basePrice = fixtures.analysis(fixtures.mintA).priceUsd;

    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: {
          __agAx: 1,
          r: [100, 770, 80, 400],
          t: [
            [50, basePrice * 2],
            [250, basePrice],
            [350, basePrice * 0.5],
          ],
        },
      }),
    );
    const entryRow = sr.querySelector<HTMLElement>(
      '[data-rail-handle="entry"]',
    )?.parentElement;
    const tpRow = sr.querySelector<HTMLElement>(
      '[data-rail-handle="tp"]',
    )?.parentElement;
    expect(entryRow?.style.top).toBe("250px");
    expect(tpRow?.style.top).toBe("150px");

    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: {
          __agAx: 1,
          r: [100, 770, 80, 400],
          t: [
            [110, basePrice * 2],
            [310, basePrice],
            [410, basePrice * 0.5],
          ],
        },
      }),
    );
    expect(entryRow?.style.top).toBe("310px");
    expect(tpRow?.style.top).toBe("210px");

    expect(sr.textContent).toContain("Vault 0.000 SOL");
    expect(sr.textContent).toContain("Pos 0");
    dispatchBroadcast(
      {
        type: "GUARD_EVENT_BROADCAST",
        event: {
          type: "PRICE_TICK",
          wallet: fixtures.wallet,
          mint: fixtures.mintA,
          priceUsd: basePrice * 0.9,
          marketCapUsd: 180000,
          peakPriceUsd: basePrice,
          pnlPct: -10,
          devHoldingPct: 2,
          timestamp: new Date().toISOString(),
        },
      },
      sender,
    );
    expect(sr.textContent).toContain("Watch -10.0% (0 pos)");
    expect(sr.textContent).not.toContain("PnL -10.0%");

    await click(sr, "Exit 100%");
    expect(sr.textContent).toContain("No Position");
    expect(messages().filter((m) => m.type === "API_BUILD_TX")).toHaveLength(0);

    await click(sr, "Buy 0.1 SOL");
    expect(sr.textContent).toContain("Insufficient SOL");
    expect(messages().filter((m) => m.type === "API_BUILD_TX")).toHaveLength(0);
  });
});
