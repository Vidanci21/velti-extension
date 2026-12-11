import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAdapter } from "../src/adapters";
import { maintainHudHost } from "../src/content/hostLifecycle";
import {
  observeSpaNavigation,
  resolveObservedTarget,
} from "../src/content/spaObserver";

const mint = "9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU";
const adapter = resolveAdapter("https://axiom.trade/meme/x")!;
const cleanups: Array<() => void> = [];
beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState({}, "", "/");
  document.body.innerHTML = "";
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});
function observe() {
  const listener = vi.fn<(mint: string | null, url: string) => void>();
  const cleanup = observeSpaNavigation(adapter, listener);
  cleanups.push(cleanup);
  return { listener, cleanup };
}

describe("SPA observation", () => {
  it("observes push/replace, deduplicates, and restores history", async () => {
    const original = history.pushState;
    const { listener, cleanup } = observe();
    history.pushState({}, "", `/meme/${mint}`);
    expect(listener).toHaveBeenLastCalledWith(mint, location.href);
    history.replaceState({}, "", `/t/${mint}`);
    const count = listener.mock.calls.length;
    history.replaceState({}, "", `/t/${mint}`);
    expect(listener).toHaveBeenCalledTimes(count);
    history.replaceState({}, "", "/invalid");
    document.body.innerHTML = `<div data-mint="${mint}"></div>`;
    await vi.advanceTimersByTimeAsync(150);
    expect(listener).toHaveBeenLastCalledWith(mint, location.href);
    cleanup();
    expect(history.pushState).toBe(original);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("detects unpatched Main World navigation within 400ms", async () => {
    const mainWorldPush = history.pushState.bind(history);
    const { listener } = observe();
    mainWorldPush({}, "", `/meme/${mint}`);
    expect(listener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(listener).toHaveBeenLastCalledWith(mint, location.href);
  });

  it("handles popstate and hashchange without duplicate emissions", () => {
    const mainWorldReplace = history.replaceState.bind(history);
    const { listener } = observe();
    mainWorldReplace({}, "", `/meme/${mint}`);
    dispatchEvent(new PopStateEvent("popstate"));
    expect(listener).toHaveBeenLastCalledWith(mint, location.href);
    mainWorldReplace({}, "", `/meme/${mint}#trade`);
    dispatchEvent(new HashChangeEvent("hashchange"));
    const count = listener.mock.calls.length;
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect(listener).toHaveBeenCalledTimes(count);
  });

  it("does not starve under continuous mutations and handles attribute updates", async () => {
    const { listener } = observe();
    const token = document.createElement("a");
    document.body.append(token);
    for (let i = 0; i < 10; i++) {
      token.setAttribute("data-mint", mint);
      document.body.append(document.createElement("span"));
      await vi.advanceTimersByTimeAsync(30);
    }
    expect(listener).toHaveBeenLastCalledWith(mint, location.href);
    expect(listener).toHaveBeenCalledTimes(2);
    token.removeAttribute("data-mint");
    token.setAttribute("href", `https://solscan.io/token/${mint}`);
    await vi.advanceTimersByTimeAsync(160);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("reference counts shared patches and cleanup is idempotent", async () => {
    const original = history.pushState;
    const first = observe();
    const patched = history.pushState;
    const second = observe();
    first.cleanup();
    first.cleanup();
    expect(history.pushState).toBe(patched);
    history.pushState({}, "", `/meme/${mint}`);
    expect(first.listener).toHaveBeenCalledTimes(1);
    expect(second.listener).toHaveBeenCalledTimes(2);
    second.cleanup();
    expect(history.pushState).toBe(original);
    document.body.innerHTML = `<div data-mint="${mint}"></div>`;
    dispatchEvent(new PopStateEvent("popstate"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(second.listener).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("keeps a closed HUD shadow host on body across host and body removal", async () => {
  document.body.innerHTML = "<main></main>";
  const host = document.createElement("div");
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.textContent = "private HUD";
  const cleanup = maintainHudHost(host);
  cleanups.push(cleanup);
  expect(host.parentElement).toBe(document.body);
  expect(host.shadowRoot).toBeNull();
  expect(document.querySelector("main")?.contains(host)).toBe(false);
  host.remove();
  await Promise.resolve();
  expect(host.isConnected).toBe(true);
  const replacement = document.createElement("body");
  document.body.replaceWith(replacement);
  await Promise.resolve();
  expect(host.parentElement).toBe(replacement);
  expect(shadow.textContent).toBe("private HUD");
  cleanup();
  host.remove();
  await Promise.resolve();
  expect(host.isConnected).toBe(false);
});

it.each(["ethereum", "robinhood"])(
  "rejects removed network %s even with Solana DOM fallback",
  (network) => {
    const dex = resolveAdapter("https://dexscreener.com/")!;
    document.body.innerHTML = `<div data-mint="${mint}"></div>`;
    expect(
      resolveObservedTarget(
        dex,
        new URL(
          `https://dexscreener.com/${network}/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`,
        ),
        document,
      ),
    ).toBeNull();
  },
);
