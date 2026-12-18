import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axiomAdapter } from "../src/adapters/axiomAdapter";
import {
  createHudRuntime,
  type HudRuntimeController,
} from "../src/content/hudRuntime";
import { HUD_STYLES } from "../src/content/hudStyles";
import { createContentBootstrap } from "../src/content/index";
import {
  DEFAULT_HUD_LAYOUT,
  HUD_LAYOUT_KEY,
  HUD_SETTINGS_KEY,
} from "../src/shared/hudConfig";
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
const storageListeners = new Set<
  (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
>();
let storageData: Record<string, unknown> = {};

const dispatchBroadcast = (
  message: unknown,
  senderInfo: chrome.runtime.MessageSender,
) => {
  for (const cb of [...listeners]) cb(message, senderInfo);
};

const emitStorageChange = (key: string, newValue: unknown) => {
  const oldValue = storageData[key];
  storageData[key] = newValue;
  for (const cb of [...storageListeners]) {
    cb({ [key]: { oldValue, newValue } }, "local");
  }
};

let handler: (message: HudRuntimeRequest) => Promise<unknown>;
let runtime: HudRuntimeController | null = null;
const sender: chrome.runtime.MessageSender = { id: "extension-test" };

const messages = () =>
  vi.mocked(sendHudMessage).mock.calls.map(([message]) => message);

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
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
  storageData = {};
  vi.useFakeTimers();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  listeners.clear();
  storageListeners.clear();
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
    storage: {
      local: {
        get: vi.fn(async (key: string) =>
          key in storageData ? { [key]: storageData[key] } : {},
        ),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(storageData, items);
        }),
      },
      onChanged: {
        addListener: (
          cb: (
            changes: Record<string, chrome.storage.StorageChange>,
            area: string,
          ) => void,
        ) => storageListeners.add(cb),
        removeListener: (
          cb: (
            changes: Record<string, chrome.storage.StorageChange>,
            area: string,
          ) => void,
        ) => storageListeners.delete(cb),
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

describe("Velti Floating HUD — Closed Shadow DOM, Settings, Presets & Security", () => {
  it("mounts closed Shadow DOM, runs debounced analysis unauthenticated, and never subscribes on visit", async () => {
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
    const host = document.getElementById("velti-shadow-host");
    expect(host).not.toBeNull();
    // Closed Shadow DOM: host.shadowRoot MUST be null externally
    expect(host?.shadowRoot).toBeNull();

    // Debounce: no API_ANALYSIS before 600ms
    expect(messages().filter((m) => m.type === "API_ANALYSIS")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(600);
    await flushMicrotasks();
    expect(messages().filter((m) => m.type === "API_ANALYSIS")).toHaveLength(1);
    expect(hud.getShadowRoot().textContent).toContain("VELTI HUD");
    expect(hud.getShadowRoot().textContent).toContain("TOKEN");
    expect(messages().filter((m) => m.type === "SUBSCRIBE_GUARD")).toHaveLength(
      0,
    );
  });

  it("rejects stale API_ANALYSIS responses when mint changes mid-flight", async () => {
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
  });

  it("proxies buys with active HUD settings and discards SIGN_AND_SEND_TX if mint changes mid-build", async () => {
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
    const builds = messages().filter((m) => m.type === "API_BUILD_TX");
    expect(builds).toHaveLength(1);
    expect(builds[0]).toMatchObject({
      type: "API_BUILD_TX",
      body: {
        amountSol: 0.1,
        slippageBps: 250,
        priorityFeeLamports: 150_000,
      },
    });

    hud.setMint(fixtures.mintB);
    finishBuild(fixtures.built);
    await flushMicrotasks();
    expect(
      messages().filter((m) => m.type === "SIGN_AND_SEND_TX"),
    ).toHaveLength(0);
  });

  it("switches to HUD Settings, persists changes to chrome.storage.local, and live-updates micro-lines", async () => {
    const hud = await mountHud();
    const sr = hud.getShadowRoot();
    expect(sr.textContent).toContain("Slippage: 2.5%");
    expect(sr.textContent).toContain("Priority: Turbo");
    expect(sr.textContent).toContain("MEV Protect: On");
    expect(sr.textContent).toContain("Auto-Retry: On");
    expect(sr.textContent).toContain("Gas: Fast");

    await click(sr, "HUD Settings");
    expect(sr.textContent).toContain("HUD SETTINGS");

    await click(sr, "5%");
    await click(sr, "Ultra");
    await click(sr, "Max");
    await click(sr, "MEV Protect");
    await click(sr, "Save Settings");

    expect(sr.textContent).toContain("VELTI HUD");
    expect(sr.textContent).toContain("Slippage: 5%");
    expect(sr.textContent).toContain("Priority: Ultra");
    expect(sr.textContent).toContain("MEV Protect: Off");
    expect(sr.textContent).toContain("Gas: Max");
    expect(storageData[HUD_SETTINGS_KEY]).toMatchObject({
      slippagePct: 5,
      priorityFee: "ultra",
      gas: "max",
      mevProtect: false,
    });
  });

  it("edits Buy and Sell presets inline with validation and persists to chrome.storage.local", async () => {
    const hud = await mountHud();
    const sr = hud.getShadowRoot();

    await click(sr, "Edit Buy Presets");
    expect(sr.textContent).toContain("EDIT PRESETS");

    const buy1 = sr.querySelector<HTMLInputElement>(
      '[aria-label="Buy preset 1 SOL"]',
    )!;
    const sell1 = sr.querySelector<HTMLInputElement>(
      '[aria-label="Sell preset 1 percent"]',
    )!;
    expect(buy1.value).toBe("0.01");
    expect(sell1.value).toBe("10");

    // Reject invalid sell > 100
    sell1.value = "150";
    sell1.dispatchEvent(new Event("input", { bubbles: true }));
    await click(sr, "Save Presets");
    expect(sr.textContent).toContain("between 1% and 100%");

    // Valid edit saves and updates main HUD buttons
    buy1.value = "0.25";
    buy1.dispatchEvent(new Event("input", { bubbles: true }));
    sell1.value = "15";
    sell1.dispatchEvent(new Event("input", { bubbles: true }));
    await click(sr, "Save Presets");

    expect(sr.querySelector('[aria-label="Buy 0.25 SOL"]')).not.toBeNull();
    expect(sr.querySelector('[aria-label="Sell 15%"]')).not.toBeNull();
    expect(storageData[HUD_SETTINGS_KEY]).toMatchObject({
      buyPresets: [0.25, 0.1, 1, 10],
      sellPresets: [15, 25, 50, 100],
    });
  });

  it("toggles Pin lock, collapses to dock chip on Close/Alt+G, pauses polling, and handles HUD Dock Reset", async () => {
    const hud = await mountHud();
    const sr = hud.getShadowRoot();

    // Toggle Pin lock
    const pinBtn = sr.querySelector<HTMLButtonElement>(
      '[aria-label="Pin HUD"]',
    )!;
    expect(pinBtn.getAttribute("aria-pressed")).toBe("false");
    await click(sr, "Pin HUD");
    expect(
      sr.querySelector('[aria-label="Pin HUD"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      sr
        .querySelector('[data-testid="hud-resize-grip"]')
        ?.classList.contains("p"),
    ).toBe(true);
    expect(storageData[HUD_LAYOUT_KEY]).toMatchObject({ pinned: true });

    // Close button hides the HUD completely, notifies background, and pauses polling
    await click(sr, "Close HUD");
    expect(sr.querySelector("#velti-hud-container")).toBeNull();
    expect(sr.textContent).not.toContain("Open");
    expect(sr.textContent).not.toContain("VELTI HUD");
    expect(messages().some((m) => m.type === "CLOSE_HUD")).toBe(true);

    const count = messages().length;
    await vi.advanceTimersByTimeAsync(16000);
    await flushMicrotasks();
    expect(messages()).toHaveLength(count);

    // HUD Dock -> Reset from Side Panel restores default width 420, unpinned, visible
    emitStorageChange(HUD_LAYOUT_KEY, {
      ...DEFAULT_HUD_LAYOUT,
      resetNonce: Date.now(),
    });
    await flushMicrotasks();
    const container = sr.querySelector<HTMLElement>("#velti-hud-container");
    expect(container).not.toBeNull();
    expect(container?.style.width).toBe("380px");
    expect(
      sr.querySelector('[aria-label="Pin HUD"]')?.getAttribute("aria-pressed"),
    ).toBe("false");

    // Alt+G toggles collapsed chip
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", altKey: true }),
    );
    await flushMicrotasks();
    expect(sr.textContent).toContain("Open");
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
      expect(sr.textContent).not.toContain("Auto-Exit");

      dispatchBroadcast(
        { ...event, event: { ...event.event, mint: fixtures.mintB } },
        sender,
      );
      expect(sr.textContent).not.toContain("Auto-Exit");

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
    await flushMicrotasks();
    expect(loadRuntime).toHaveBeenCalledTimes(1);
    expect(boot.isRuntimeLoaded()).toBe(true);

    boot.destroy();
  });

  it("keeps HUD closed across token navigation until re-opened via SESSION_STATE_BROADCAST", async () => {
    window.history.replaceState({}, "", `/meme/${fixtures.mintA}`);
    const runtimeMod = await import("../src/content/hudRuntime");
    let sr: ShadowRoot | null = null;
    const testAdapter = {
      ...axiomAdapter,
      matchesHost: () => true,
      extractTarget: undefined,
      extractMint: (url: URL) => url.pathname.split("/").pop() ?? null,
    };
    const boot = createContentBootstrap({
      adapter: testAdapter,
      loadRuntime: async () => ({
        createHudRuntime: (opts) => {
          const ctrl = runtimeMod.createHudRuntime(opts);
          sr = ctrl.getShadowRoot();
          return ctrl;
        },
      }),
      debounceMs: 0,
    });
    await flushMicrotasks();
    await flushMicrotasks();

    const host = document.getElementById("velti-shadow-host") as HTMLElement;
    expect(host).not.toBeNull();
    expect(sr).not.toBeNull();
    expect(sr!.querySelector("#velti-hud-container")).not.toBeNull();

    // Closing the HUD hides it and persists dismissal
    await click(sr!, "Close HUD");
    expect(sr!.querySelector("#velti-hud-container")).toBeNull();

    // Navigating to another token must NOT re-open the HUD
    window.history.pushState({}, "", `/meme/${fixtures.mintB}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flushMicrotasks();
    expect(sr!.querySelector("#velti-hud-container")).toBeNull();

    // Clicking the HUD button in the side panel broadcasts hudActive: true and re-opens it
    dispatchBroadcast(
      { type: "SESSION_STATE_BROADCAST", unlocked: true, hudActive: true },
      sender,
    );
    await flushMicrotasks();
    expect(sr!.querySelector("#velti-hud-container")).not.toBeNull();

    boot.destroy();
  });

  it("blocks 0-balance sell/buy and renders live profit, loss, and flat P&L states", async () => {
    const oldHandler = handler;
    handler = (m) =>
      m.type === "GET_TOKEN_POSITION"
        ? Promise.resolve({ sol: 0, token: 0, tokenUsd: 0 })
        : oldHandler(m);

    const hud = await mountHud(fixtures.mintA, axiomAdapter, 0);
    const sr = hud.getShadowRoot();

    // 0-balance vault shows flat 0.00 SOL (0.0%) and blocks Sell/Buy with clear messages
    expect(sr.textContent).toContain("0.00 SOL");
    expect(sr.textContent).toContain("(0.0%)");

    await click(sr, "Sell 100%");
    expect(sr.textContent).toContain("No Position");
    expect(messages().filter((m) => m.type === "API_BUILD_TX")).toHaveLength(0);

    await click(sr, "Buy 0.1 SOL");
    expect(sr.textContent).toContain("Insufficient SOL");
    expect(messages().filter((m) => m.type === "API_BUILD_TX")).toHaveLength(0);
  });

  it("auto-subscribes to Anti-Rug on buy and toggles protection via UPDATE_GUARD_LEVELS", async () => {
    const hud = await mountHud();
    const sr = hud.getShadowRoot();

    const toggle = sr.querySelector<HTMLButtonElement>(
      '[aria-label="Anti-Rug Protection"]',
    );
    expect(toggle?.getAttribute("aria-checked")).toBe("true");

    await click(sr, "Buy 0.1 SOL");
    const subs = messages().filter((m) => m.type === "SUBSCRIBE_GUARD");
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({
      type: "SUBSCRIBE_GUARD",
      subscription: {
        type: "SUBSCRIBE_POSITION",
        mint: fixtures.mintA,
        antiRugEnabled: true,
      },
    });

    await click(sr, "Anti-Rug Protection");
    expect(
      sr
        .querySelector('[aria-label="Anti-Rug Protection"]')
        ?.getAttribute("aria-checked"),
    ).toBe("false");
    expect(storageData[HUD_SETTINGS_KEY]).toMatchObject({
      antiRugEnabled: false,
    });
    const updates = messages().filter((m) => m.type === "UPDATE_GUARD_LEVELS");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      type: "UPDATE_GUARD_LEVELS",
      subscription: {
        type: "UPDATE_POSITION_LEVELS",
        mint: fixtures.mintA,
        antiRugEnabled: false,
      },
    });
  });

  it("expands HUD_STYLES without corrupted tokens and prevents duplicate HUD hosts on re-mount", async () => {
    expect(HUD_STYLES).not.toContain("undefined");
    expect(HUD_STYLES).not.toMatch(/[$~][0-9A-Za-z]/);
    expect(HUD_STYLES).toContain(".velti-hud{");
    expect(HUD_STYLES).toContain(".ar{border-top:1px solid #1C1E26;");

    const first = createHudRuntime({
      adapter: axiomAdapter,
      initialMint: fixtures.mintA,
      debounceMs: 0,
    });
    const second = createHudRuntime({
      adapter: axiomAdapter,
      initialMint: fixtures.mintA,
      debounceMs: 0,
    });
    runtime = second;
    await flushMicrotasks();

    expect(document.querySelectorAll("#velti-shadow-host")).toHaveLength(1);
    first.destroy();
  });

  it("computes dynamic PnL with live solPriceUsd and syncs Paper Trading from Settings storage", async () => {
    const oldHandler = handler;
    let paperOn = false;
    let paperBal = 10;
    handler = async (m) => {
      if (m.type === "GET_PAPER_STATE") {
        return { enabled: paperOn, startingSol: 10, solBalance: paperBal };
      }
      if (m.type === "GET_TOKEN_POSITION") {
        return {
          sol: paperOn ? paperBal : 0.1,
          token: 850,
          tokenUsd: 0.85,
          solPriceUsd: 85,
          investedSol: 0.01,
          entryPriceUsd: 0.001,
          paper: paperOn,
        };
      }
      if (m.type === "PAPER_TRADE") {
        paperBal -= m.amountSol ?? 0;
        return {
          signature: "PAPER_test_1",
          solBalance: paperBal,
          tokens: 8500,
          investedSol: 0.1,
          entryPriceUsd: 0.001,
          execPriceUsd: 0.001,
          feeSol: 0.0008,
        };
      }
      return oldHandler(m);
    };

    const hud = await mountHud(fixtures.mintA);
    const sr = hud.getShadowRoot();
    // With real solPriceUsd=85 and 850 tokens @ $0.001 = $0.85 = 0.0100 SOL (NOT -43% from hardcoded 150!)
    expect(sr.textContent).toContain("0.0100 SOL");
    // Live PRICE_TICK (+20% to $0.0012) immediately updates Current & Net PnL dynamically
    dispatchBroadcast(
      {
        type: "GUARD_EVENT_BROADCAST",
        event: {
          type: "PRICE_TICK",
          wallet: fixtures.wallet,
          mint: fixtures.mintA,
          priceUsd: 0.0012,
          marketCapUsd: 120_000,
          peakPriceUsd: 0.0012,
          pnlPct: 20,
          devHoldingPct: 2,
          timestamp: new Date().toISOString(),
        },
      },
      sender,
    );
    await flushMicrotasks();
    expect(sr.textContent).toContain("0.0120 SOL");
    expect(sr.textContent).toContain("+20.0%");

    // Live terminal document.title tick patches PnL in-place (same DOM button ref) and renders Chart Entry overlay
    const chartEl = document.createElement("div");
    chartEl.setAttribute("data-testid", "chart-container");
    chartEl.getBoundingClientRect = () =>
      ({
        top: 50,
        left: 20,
        width: 800,
        height: 400,
        bottom: 450,
        right: 820,
        x: 20,
        y: 50,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(chartEl);
    const buyBtnBefore = sr.querySelector('button[aria-label="Buy 0.1 SOL"]');
    document.title = "$0.0014 | TOKEN";
    vi.advanceTimersByTime(300);
    await flushMicrotasks();
    expect(sr.querySelector('button[aria-label="Buy 0.1 SOL"]')).toBe(
      buyBtnBefore,
    );
    expect(sr.textContent).toContain("0.0140 SOL");
    expect(sr.textContent).toContain("+40.0%");
    const ovEl = sr.querySelector<HTMLElement>(".ov");
    const ovLnEl = sr.querySelector<HTMLElement>(".ovl");
    // Without calibrated chart Y-axis, entry overlay stays hidden (no fake drifting line)
    expect(ovEl?.style.display).toBe("none");
    // Calibrated linear Y-axis ($0.002 -> y=0, $0.001 -> y=200, $0.000 -> y=400; canvas top=50, width=70)
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { __agAx: 1, f: [400, -200_000, 0, 50, 70, 0.001] },
        source: window,
      }),
    );
    await flushMicrotasks();
    expect(ovEl?.style.display).toBe("block");
    expect(ovLnEl?.style.top).toBe("200px");
    expect(sr.textContent).toContain("ENTRY $0.00100 · +40.0%");
    // When price moves again, PnL updates live while ENTRY line Y stays static at 200px
    document.title = "$0.0018 | TOKEN";
    vi.advanceTimersByTime(300);
    await flushMicrotasks();
    expect(ovLnEl?.style.top).toBe("200px");
    expect(sr.textContent).toContain("ENTRY $0.00100 · +80.0%");
    chartEl.remove();
    document.title = "";

    // Enable Paper Trading from Popup Settings (persisted to chrome.storage.local -> syncs HUD immediately)
    paperOn = true;
    emitStorageChange("velti_paper_state_v1", {
      enabled: true,
      startingSol: 10,
      solBalance: 10,
    });
    await flushMicrotasks();
    expect(sr.textContent).toContain("10.00 SOL");

    await click(sr, "Buy 0.1 SOL");

    expect(messages().some((m) => m.type === "PAPER_TRADE")).toBe(true);
    expect(messages().some((m) => m.type === "API_BUILD_TX")).toBe(false);
    expect(sr.textContent).toContain("(PAPER)");
  });
});
