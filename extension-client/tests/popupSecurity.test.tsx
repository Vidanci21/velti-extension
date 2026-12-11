import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Popup } from "../src/popup/Popup";
import {
  type PopupRuntimeRequest,
  sendPopupMessage,
} from "../src/shared/popupProtocol";
import * as fixtures from "./uiFixtures";

vi.mock("../src/shared/popupProtocol", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/shared/popupProtocol")>()),
  sendPopupMessage: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;
let handler: (message: PopupRuntimeRequest) => Promise<unknown>;

const messages = () =>
  vi.mocked(sendPopupMessage).mock.calls.map(([message]) => message);

async function render() {
  await act(async () => root.render(React.createElement(Popup)));
}

async function click(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find(
    (node) => node.textContent?.trim() === label,
  );
  expect(button, label).toBeDefined();
  await act(async () =>
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
}

async function clickContains(fragment: string) {
  const button = Array.from(container.querySelectorAll("button")).find((node) =>
    node.textContent?.includes(fragment),
  );
  expect(button, fragment).toBeDefined();
  await act(async () =>
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
}

async function clickAria(ariaLabel: string) {
  const button = container.querySelector<HTMLButtonElement>(
    `button[aria-label="${ariaLabel}"]`,
  );
  expect(button, ariaLabel).not.toBeNull();
  await act(async () =>
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
}

async function setInput(element: HTMLInputElement | null, value: string) {
  expect(element).not.toBeNull();
  await act(async () => {
    if (element) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

async function input(selector: string, value: string) {
  await setInput(container.querySelector<HTMLInputElement>(selector), value);
}

async function submit(index = 0) {
  await act(async () =>
    container
      .querySelectorAll("form")
      [index]?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  handler = async (message) => {
    switch (message.type) {
      case "GET_WALLET_STATUS":
        return fixtures.status;
      case "API_HEALTH":
        return fixtures.health;
      case "API_STATS":
      case "API_REGISTER":
        return fixtures.stats;
      case "API_BALANCES":
        return {
          chain: "solana",
          wallet: fixtures.wallet,
          totalUsd: 150,
          balances: [
            {
              symbol: "SOL",
              name: "Solana",
              decimals: 9,
              rawBalance: "1000000000",
              uiBalance: "1.0",
              valueUsd: 150,
              isNative: true,
            },
            {
              symbol: "USDT",
              name: "Tether USD",
              address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
              decimals: 6,
              rawBalance: "25000000",
              uiBalance: "25",
              valueUsd: 25,
              isNative: false,
            },
          ],
          mode: "mock",
        };
      case "GET_PREFERENCES":
        return fixtures.preferences;
      case "CREATE_WALLET":
        return {
          publicKey: fixtures.wallet,
          mnemonic:
            "abandon ability able about above absent absorb abstract absurd abuse access accident",
        };
      case "EXPORT_PRIVATE_KEY":
        return "EXPORTED_SECRET";
      default:
        return undefined;
    }
  };
  vi.mocked(sendPopupMessage)
    .mockReset()
    .mockImplementation(
      <T,>(message: PopupRuntimeRequest) => handler(message) as Promise<T>,
    );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("minimal SOL vault popup security", () => {
  it("proxies authenticated health, balances, and stats through the worker", async () => {
    await render();
    expect(messages()).toContainEqual({ type: "API_HEALTH" });
    expect(messages()).toContainEqual({
      type: "API_STATS",
      wallet: fixtures.wallet,
    });
    expect(messages()).toContainEqual({
      type: "API_BALANCES",
      wallet: fixtures.wallet,
    });
    expect(container.textContent).toContain("1.0000 SOL");
    expect(container.textContent).toContain("STARTER_65 · 65 bps");
    expect(container.textContent).toContain("35%/90d → 15%");
    expect(container.textContent).not.toContain("Ethereum");
    expect(container.textContent).not.toContain("Robinhood");
    expect(container.textContent).not.toContain("PRO_PASS");
  });

  it("enforces isolated vault generation (no external import UI), blocks weak passwords, normalizes referral, and requires seed backup ack", async () => {
    let created = false;
    const oldHandler = handler;
    handler = (message) => {
      if (message.type === "GET_WALLET_STATUS") {
        return Promise.resolve({
          ...fixtures.status,
          exists: created,
          unlocked: created,
          publicKey: created ? fixtures.wallet : null,
        });
      }
      if (message.type === "CREATE_WALLET") {
        created = true;
      }
      return oldHandler(message);
    };

    await render();
    expect(container.textContent).toContain("Create Isolated SOL Vault");
    expect(container.textContent).not.toContain("Import Existing");

    const passwords = container.querySelectorAll<HTMLInputElement>(
      'input[type="password"]',
    );
    expect(passwords).toHaveLength(2);

    await setInput(passwords[0] ?? null, "12345678");
    await setInput(passwords[1] ?? null, "12345678");
    await submit();
    expect(messages().filter((m) => m.type === "CREATE_WALLET")).toHaveLength(
      0,
    );

    await setInput(passwords[0] ?? null, "Secure_Pass1!");
    await setInput(passwords[1] ?? null, "Secure_Pass1!");
    await input("#ag-referral-code", "  ref_xyz  ");
    await submit();

    expect(messages()).toContainEqual({
      type: "SAVE_PREFERENCES",
      preferences: { ...fixtures.preferences, referralCode: "REF_XYZ" },
    });
    expect(messages()).toContainEqual({
      type: "API_REGISTER",
      body: { wallet: fixtures.wallet, referralCodeUsed: "REF_XYZ" },
    });

    expect(container.textContent).toContain("12-Word Recovery Phrase");
    const confirmBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "I Saved My Phrase",
    );
    expect(confirmBtn?.disabled).toBe(true);
    const checkbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    await act(async () => {
      checkbox?.click();
    });
    expect(confirmBtn?.disabled).toBe(false);
    await click("I Saved My Phrase");
    expect(container.textContent).toContain("SOL Vault Balance");
  });

  it("copies Solana address, toggles theme, and handles lock errors cleanly", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const oldHandler = handler;
    handler = (m) =>
      m.type === "LOCK_WALLET"
        ? Promise.reject(new Error("Worker unavailable"))
        : oldHandler(m);

    await render();
    await clickAria("Copy Solana address");
    expect(writeText).toHaveBeenLastCalledWith(fixtures.wallet);

    await clickAria("Toggle theme");
    expect(container.querySelector(".theme-dark")).not.toBeNull();

    await click("Lock");
    expect(container.textContent).toContain("Worker unavailable");
  });

  it("auto-hides exported secrets after 30s and clears timers on unmount", async () => {
    await render();
    await clickContains("Settings, Backup");
    await click("Export Private Key");
    await input('input[type="password"]', "secure-pass");
    await submit();
    expect(container.textContent).toContain("EXPORTED_SECRET");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_999);
    });
    expect(container.textContent).toContain("EXPORTED_SECRET");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(container.textContent).not.toContain("EXPORTED_SECRET");

    await input('input[type="password"]', "secure-pass");
    await submit();
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(container);
  });

  it("requires explicit reset confirmation on the locked screen", async () => {
    const oldHandler = handler;
    let deleted = false;
    handler = (message) => {
      if (message.type === "GET_WALLET_STATUS") {
        return Promise.resolve({
          ...fixtures.status,
          exists: !deleted,
          unlocked: false,
          publicKey: deleted ? null : fixtures.wallet,
        });
      }
      if (message.type === "DELETE_WALLET") {
        deleted = true;
        return Promise.resolve(undefined);
      }
      return oldHandler(message);
    };
    await render();
    await click("Reset Vault");
    expect(messages().some((m) => m.type === "DELETE_WALLET")).toBe(false);
    await click("Cancel");
    expect(messages().some((m) => m.type === "DELETE_WALLET")).toBe(false);
    await click("Reset Vault");
    await click("Confirm Reset");
    expect(messages()).toContainEqual({ type: "DELETE_WALLET" });
    expect(container.textContent).toContain("Vault reset.");
  });

  it("builds/signs zero-fee Solana withdrawals and discards stale builds when closing Withdraw", async () => {
    let resolveBuild: (value: unknown) => void = () => {};
    const oldHandler = handler;
    handler = (message) => {
      if (message.type === "API_SOL_BUILD_TRANSFER") {
        return new Promise((resolve) => {
          resolveBuild = resolve;
        });
      }
      if (message.type === "SIGN_AND_SEND_SOL_TRANSFER") {
        return Promise.resolve({
          txSignature: "5SolSendSigMock1111111111111111111111111111111111",
          confirmed: true,
          explorerUrl:
            "https://solscan.io/tx/5SolSendSigMock1111111111111111111111111111111111",
          mode: "mock",
        });
      }
      return oldHandler(message);
    };

    await render();
    await click("Deposit");
    expect(container.textContent).toContain(fixtures.wallet);

    await click("Withdraw");
    await input(
      'input[placeholder="Recipient Solana address..."]',
      fixtures.mintA,
    );
    await input('input[placeholder="Amount (e.g. 0.1)"]', "0.5");
    await click("Build Transfer");

    await click("Deposit");
    await act(async () =>
      resolveBuild({
        requestId: "stale-transfer",
        chain: "solana",
        wallet: fixtures.wallet,
        recipient: fixtures.mintA,
        decimals: 9,
        amountHuman: "0.5",
        rawAmount: "500000000",
        protocolFeeLamports: "0",
        estimatedNetworkFeeLamports: "5000",
        priorityFeeLamports: "0",
        createsRecipientAta: false,
        unsignedTxBase64: "AAAA",
        recentBlockhash: fixtures.mintB,
        mode: "mock",
      }),
    );
    await click("Withdraw");
    expect(container.textContent).not.toContain("Confirm & Sign");
    expect(
      messages().some((m) => m.type === "SIGN_AND_SEND_SOL_TRANSFER"),
    ).toBe(false);
  });

  it("controls active terminal HUD session, saves auto-lock duration, and shows update banner", async () => {
    vi.stubGlobal("chrome", {
      tabs: {
        query: vi.fn(async () => [
          { id: 42, url: "https://axiom.trade/meme/test" },
        ]),
      },
    });
    const oldHandler = handler;
    let hudActive = false;
    handler = async (message) => {
      if (message.type === "API_HEALTH") {
        return { ...fixtures.health, version: "1.2.0" };
      }
      if (message.type === "GET_WALLET_STATUS") {
        return {
          ...fixtures.status,
          hudActive,
          activeHudTabId: hudActive ? 42 : null,
          autoLockMinutes: 15,
        };
      }
      if (message.type === "SET_HUD_ACTIVE") {
        hudActive = message.active;
        return { hudActive, activeHudTabId: hudActive ? 42 : null };
      }
      return oldHandler(message);
    };

    await render();
    expect(container.textContent).toContain("Update available: v1.2.0");
    await click("Dismiss");
    expect(container.textContent).not.toContain("Update available:");

    expect(container.textContent).toContain("Axiom · HUD Closed");
    await click("Open HUD");
    expect(messages()).toContainEqual({
      type: "SET_HUD_ACTIVE",
      active: true,
      tabId: 42,
    });
    expect(container.textContent).toContain("Axiom · HUD Active");

    await click("Hide HUD");
    expect(messages()).toContainEqual({
      type: "SET_HUD_ACTIVE",
      active: false,
      tabId: 42,
    });

    await clickContains("Settings, Backup");
    expect(container.textContent).toContain("Session & Auto-Lock");
    await click("30m");
    expect(messages()).toContainEqual({
      type: "SAVE_PREFERENCES",
      preferences: { ...fixtures.preferences, autoLockMinutes: 30 },
    });
  });
});
