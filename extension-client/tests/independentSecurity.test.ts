import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axiomAdapter } from "../src/adapters/axiomAdapter";
import {
  createHudRuntime,
  type HudRuntimeController,
} from "../src/content/hudRuntime";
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
  it("keeps pending subscriptions for different mints ordered and disables only the requested mint", async () => {
    let finishA = () => {};
    const original = handler;
    handler = (message) =>
      message.type === "SUBSCRIBE_GUARD" &&
      message.subscription.mint === fixtures.mintA
        ? new Promise<void>((resolve) => {
            finishA = resolve;
          })
        : original(message);
    const sr = await render();
    await click(sr, "Anti-Rug Guard");
    await render(fixtures.mintB);
    await click(sr, "Anti-Rug Guard");
    await click(sr, "Anti-Rug Guard");
    finishA();
    await flushMicrotasks();
    const changes = messages().filter(
      (message) =>
        message.type === "SUBSCRIBE_GUARD" ||
        message.type === "UNSUBSCRIBE_GUARD",
    );
    expect(changes).toHaveLength(3);
    expect(changes[0]).toMatchObject({
      type: "SUBSCRIBE_GUARD",
      subscription: { mint: fixtures.mintA },
    });
    expect(changes[1]).toMatchObject({
      type: "SUBSCRIBE_GUARD",
      subscription: { mint: fixtures.mintB },
    });
    expect(changes[2]).toMatchObject({
      type: "UNSUBSCRIBE_GUARD",
      subscription: { mint: fixtures.mintB },
    });
  });

  it("does not rearm protection from stale buy state after the user disables it during signing", async () => {
    let finishSigning: (value: unknown) => void = () => {};
    const original = handler;
    handler = (message) =>
      message.type === "SIGN_AND_SEND_TX"
        ? new Promise((resolve) => {
            finishSigning = resolve;
          })
        : original(message);
    const sr = await render();
    await click(sr, "Anti-Rug Guard");
    await click(sr, "Buy 0.1 SOL");
    await click(sr, "Anti-Rug Guard");
    expect(
      messages().filter((message) => message.type === "UNSUBSCRIBE_GUARD"),
    ).toHaveLength(1);
    finishSigning({
      signature: "signature",
      signedTxBase64: "signed",
      mode: "mock",
    });
    await flushMicrotasks();
    expect(
      sr
        .querySelector('[aria-label="Anti-Rug Guard"]')
        ?.getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      messages().filter((message) => message.type === "SUBSCRIBE_GUARD"),
    ).toHaveLength(1);
  });

  it("does not arm protection through the debug simulation action", async () => {
    const sr = await render();
    const simulate = Array.from(sr.querySelectorAll("button")).find(
      (node) => node.textContent?.trim() === "Test Rug Alert (WS Auto-Exit)",
    );
    expect(simulate?.disabled).toBe(true);
    expect(
      messages().filter((message) => message.type === "SUBSCRIBE_GUARD"),
    ).toHaveLength(0);
    await click(sr, "Anti-Rug Guard");
    const original = handler;
    handler = (message) =>
      message.type === "API_SIMULATE_RUG"
        ? Promise.resolve({
            triggered: true,
            mint: fixtures.mintA,
            notifiedSessions: 1,
            triggerReason: "SIMULATED_RUG",
            dumpPct: 32,
            timestamp: new Date().toISOString(),
          })
        : original(message);
    await click(sr, "Test Rug Alert (WS Auto-Exit)");
    expect(
      messages().filter((message) => message.type === "API_SIMULATE_RUG"),
    ).toHaveLength(1);
    expect(
      messages().filter((message) => message.type === "SUBSCRIBE_GUARD"),
    ).toHaveLength(1);
  });
});
