import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axiomAdapter } from "../src/adapters/axiomAdapter";
import {
  createHudRuntime,
  type HudRuntimeController,
} from "../src/content/hudRuntime";
import {
  DEFAULT_HUD_LAYOUT,
  DEFAULT_HUD_SETTINGS,
  HUD_SETTINGS_KEY,
  sanitizeHudLayout,
  sanitizeHudSettings,
  slippagePctToBps,
} from "../src/shared/hudConfig";
import {
  type HudRuntimeRequest,
  sendHudMessage,
} from "../src/shared/hudProtocol";
import * as fixtures from "./uiFixtures";

vi.mock("../src/shared/hudProtocol", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/shared/hudProtocol")>()),
  sendHudMessage: vi.fn(),
}));

let runtime: HudRuntimeController | null = null;
let handler: (message: HudRuntimeRequest) => Promise<unknown>;
let storageData: Record<string, unknown> = {};

const messages = () =>
  vi.mocked(sendHudMessage).mock.calls.map(([message]) => message);

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

async function render(mint = fixtures.mintA): Promise<ShadowRoot> {
  if (!runtime) {
    runtime = createHudRuntime({
      adapter: axiomAdapter,
      initialMint: mint,
      debounceMs: 0,
    });
  } else {
    runtime.setMint(mint);
  }
  await flushMicrotasks();
  return runtime.getShadowRoot();
}

async function click(sr: ShadowRoot, label: string): Promise<void> {
  const button = Array.from(sr.querySelectorAll("button")).find(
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
  vi.stubGlobal("chrome", {
    runtime: {
      id: "independent-test",
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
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
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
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
      <T>(message: HudRuntimeRequest) => handler(message) as Promise<T>,
    );
});

afterEach(() => {
  runtime?.destroy();
  runtime = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("independent security regression review", () => {
  it("never auto-subscribes or exposes debug rug simulation actions in the Velti HUD", async () => {
    const sr = await render();
    expect(sr.textContent).not.toContain("Test Rug Alert");
    expect(
      messages().filter((message) => message.type === "SUBSCRIBE_GUARD"),
    ).toHaveLength(0);
    expect(
      messages().filter((message) => message.type === "API_SIMULATE_RUG"),
    ).toHaveLength(0);
  });

  it("drops stale signing completion if mint changes mid-flight without leaking position or toast", async () => {
    let finishSigning: (value: unknown) => void = () => {};
    const original = handler;
    handler = (message) =>
      message.type === "SIGN_AND_SEND_TX"
        ? new Promise((resolve) => {
            finishSigning = resolve;
          })
        : original(message);
    const sr = await render(fixtures.mintA);
    await click(sr, "Buy 0.1 SOL");
    await render(fixtures.mintB);
    finishSigning({
      signature: "signature",
      signedTxBase64: "signed",
      mode: "mock",
    });
    await flushMicrotasks();
    expect(sr.textContent).not.toContain("Bought 0.1 SOL");
    expect(sr.textContent).toContain("0.00 SOL");
  });

  it("sanitizes untrusted storage payloads and clamps slippageBps <= 5000 before API_BUILD_TX", async () => {
    expect(
      sanitizeHudSettings({
        buyPresets: [-1, 0, Number.NaN, 99999],
        sellPresets: [0, 150, -5, 100],
        slippagePct: 999,
        priorityFee: "evil",
        gas: "invalid",
      }),
    ).toEqual(DEFAULT_HUD_SETTINGS);

    expect(
      sanitizeHudLayout({ width: 99999, x: Number.NaN, pinned: "yes" }),
    ).toEqual({ ...DEFAULT_HUD_LAYOUT, width: 520 });

    expect(slippagePctToBps(99)).toBe(5000);

    storageData[HUD_SETTINGS_KEY] = {
      ...DEFAULT_HUD_SETTINGS,
      slippagePct: 80,
    };
    const sr = await render(fixtures.mintA);
    await click(sr, "Buy 0.1 SOL");
    const build = messages().find((m) => m.type === "API_BUILD_TX");
    expect(build).toMatchObject({
      type: "API_BUILD_TX",
      body: { slippageBps: 5000 },
    });
    // Never leaks HUD settings or layout into host webpage localStorage
    expect(localStorage.length).toBe(0);
  });
});
