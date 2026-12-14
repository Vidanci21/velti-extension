import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildQrMatrix } from "../src/popup/components/QrCode";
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

async function setInput(
  element: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
) {
  expect(element).not.toBeNull();
  await act(async () => {
    if (element) {
      const proto =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(
        element,
        value,
      );
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

async function input(selector: string, value: string) {
  await setInput(
    container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector),
    value,
  );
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
  localStorage.clear();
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
          nativeSymbol: "SOL",
          totalUsd: 175,
          updatedAt: "2026-12-14T08:00:00.000Z",
          balances: [
            {
              address: null,
              symbol: "SOL",
              name: "Solana",
              decimals: 9,
              rawBalance: "1000000000",
              uiBalance: "1.0",
              priceUsd: 150,
              valueUsd: 150,
              isNative: true,
              isStablecoin: false,
            },
            {
              symbol: "USDT",
              name: "USDT",
              address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
              decimals: 6,
              rawBalance: "25000000",
              uiBalance: "25",
              priceUsd: 1,
              valueUsd: 25,
              isNative: false,
              isStablecoin: true,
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
      case "IMPORT_WALLET":
        return {
          publicKey: fixtures.wallet,
        };
      case "EXPORT_PRIVATE_KEY":
        return "EXPORTED_SECRET";
      case "EXPORT_MNEMONIC":
        return "abandon ability able about above absent absorb abstract absurd abuse access accident";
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

describe("Velti Side Panel-first security & UI flow", () => {
  it("proxies authenticated health, balances, and stats on 03 Dashboard and supports odometer toggle, 03a Fee Tier, and 03b Asset Detail", async () => {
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

    // Odometer starts in USD and toggles cleanly to SOL without trailing "SOL" text suffix
    const odo = container.querySelector<HTMLButtonElement>(
      '[data-testid="velti-odometer"]',
    );
    expect(odo).not.toBeNull();
    expect(odo?.getAttribute("data-currency")).toBe("USD");
    await act(async () => {
      odo?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(odo?.getAttribute("data-currency")).toBe("SOL");
    expect(odo?.textContent).not.toContain("SOL");

    // Collapsed Fee Tier bar opens 03a · Fee Tier (strictly no 1.00% strikethrough / Lifetime Volume)
    const tierBar = container.querySelector<HTMLButtonElement>(
      '[data-testid="velti-fee-tier-bar"]',
    );
    await act(async () => {
      tierBar?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.textContent).toContain("Active Rate");
    expect(container.textContent).toContain("Saved");
    expect(container.textContent).toContain("Volume");
    expect(container.textContent).toContain("0.30%");
    expect(container.textContent).not.toContain("Lifetime Volume");
    expect(container.textContent).not.toContain("Never Resets");

    await clickAria("Back to dashboard");

    // Clicking Solana asset row opens 03b · Asset Detail with ONLY Send and Receive
    await clickContains("Solana");
    expect(container.textContent).toContain("Send");
    expect(container.textContent).toContain("Receive");
    expect(container.textContent).not.toContain("Swap");
    expect(container.textContent).not.toContain("Stake");
  });

  it("blocks weak passwords on 01A, creates vault, and enforces 12-word recovery backup ack on 01B", async () => {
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
    expect(container.textContent).toContain("Create New Wallet");
    await clickContains("Create New Wallet");
    expect(container.textContent).toContain("Create Vault Password");
    expect(container.textContent).toContain("Step 1 of 2");

    await input("#velti-new-password", "12345678");
    await input("#velti-confirm-password", "12345678");
    await submit();
    expect(messages().filter((m) => m.type === "CREATE_WALLET")).toHaveLength(
      0,
    );

    await input("#velti-new-password", "Secure_Pass1!");
    await input("#velti-confirm-password", "Secure_Pass1!");
    await submit();

    expect(messages()).toContainEqual({
      type: "CREATE_WALLET",
      password: "Secure_Pass1!",
    });
    expect(messages()).toContainEqual({
      type: "API_REGISTER",
      body: { wallet: fixtures.wallet },
    });

    expect(container.textContent).toContain("12-Word Recovery Phrase");
    await click("Reveal Phrase");
    expect(container.textContent).not.toContain("Reveal Phrase");

    const openBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Open Velti Vault"),
    );
    expect(openBtn?.disabled).toBe(true);
    const checkbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    await act(async () => {
      checkbox?.click();
    });
    expect(openBtn?.disabled).toBe(false);
    await clickContains("Open Velti Vault");
    expect(
      container.querySelector('[data-testid="velti-odometer"]'),
    ).not.toBeNull();
  });

  it("supports 01C Import Wallet (Private Key) -> Step 2 password encryption -> Dashboard", async () => {
    let imported = false;
    const oldHandler = handler;
    handler = (message) => {
      if (message.type === "GET_WALLET_STATUS") {
        return Promise.resolve({
          ...fixtures.status,
          exists: imported,
          unlocked: imported,
          publicKey: imported ? fixtures.wallet : null,
        });
      }
      if (message.type === "IMPORT_WALLET") {
        imported = true;
      }
      return oldHandler(message);
    };

    await render();
    await clickContains("Import Existing Wallet");
    expect(container.textContent).toContain("Import Wallet");

    await click("Private Key");
    await input(
      "#velti-import-pk",
      "5MaiiCavjCmn9Hs1o3eznqDEhRwxo7pXiAYez7keQUviUkauRiTMD8DrESdrNjN8zd9mTmVhRvBJeg5vhyvgrAhG",
    );
    await submit();

    expect(container.textContent).toContain("Create Vault Password");
    expect(container.textContent).toContain("Step 2 of 2");

    await input("#velti-new-password", "Secure_Pass1!");
    await input("#velti-confirm-password", "Secure_Pass1!");
    await submit();

    expect(messages()).toContainEqual({
      type: "IMPORT_WALLET",
      input:
        "5MaiiCavjCmn9Hs1o3eznqDEhRwxo7pXiAYez7keQUviUkauRiTMD8DrESdrNjN8zd9mTmVhRvBJeg5vhyvgrAhG",
      password: "Secure_Pass1!",
    });
    expect(
      container.querySelector('[data-testid="velti-odometer"]'),
    ).not.toBeNull();
  });

  it("copies Solana address and handles lock errors cleanly", async () => {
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

    await clickAria("Lock");
    expect(container.textContent).toContain("Worker unavailable");
  });

  it("auto-hides exported secrets after 30s and clears timers on unmount", async () => {
    await render();
    await clickAria("Settings");
    await click("Export Private Key");
    await input("#velti-export-pass", "secure-pass");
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

    await input("#velti-export-pass", "secure-pass");
    await submit();
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(container);
  });

  it("requires explicit reset confirmation on 02 Unlock Vault", async () => {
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
    expect(container.textContent).toContain("GLAD TO SEE YOU AGAIN");
    expect(container.textContent).toContain("Unlock Vault");

    await click("Forgot password? Reset wallet");
    expect(messages().some((m) => m.type === "DELETE_WALLET")).toBe(false);
    await click("Cancel");
    expect(messages().some((m) => m.type === "DELETE_WALLET")).toBe(false);
    await click("Forgot password? Reset wallet");
    await click("Confirm Reset");
    expect(messages()).toContainEqual({ type: "DELETE_WALLET" });
    expect(container.textContent).toContain("Create New Wallet");
  });

  it("renders Level-H QR + strictly 3 slogans on 04 Deposit, single Network Fee on 05 Withdraw, and discards stale builds on Back", async () => {
    let resolveBuild: (value: unknown) => void = () => {};
    const oldHandler = handler;
    handler = (message) => {
      if (message.type === "API_SOL_BUILD_TRANSFER") {
        return new Promise((resolve) => {
          resolveBuild = resolve;
        });
      }
      return oldHandler(message);
    };

    // Level-H QR matrix is >= 29x29 for Solana pubkey
    const matrix = buildQrMatrix(fixtures.wallet);
    expect(matrix.size).toBeGreaterThanOrEqual(29);

    await render();
    await click("Deposit");
    expect(container.textContent).toContain(fixtures.wallet);
    expect(container.querySelector('svg[role="img"]')).not.toBeNull();

    // Verify strictly the 3 approved slogans cycle
    const sloganBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="velti-deposit-slogan"]',
    );
    expect(sloganBtn?.textContent).toBe("FUEL THE VAULT");
    await act(async () => {
      sloganBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(sloganBtn?.textContent).toBe("LOAD THE CLIP");
    await act(async () => {
      sloganBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(sloganBtn?.textContent).toBe("FEED THE ODOMETER");
    await act(async () => {
      sloganBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(sloganBtn?.textContent).toBe("FUEL THE VAULT");

    await clickAria("Back to dashboard");

    await click("Withdraw");
    expect(container.textContent).toContain("Network Fee");
    expect(container.textContent).not.toContain("Velti Fee");
    expect(container.textContent).not.toContain("Velti Protocol Fee");

    await input("#velti-send-recipient", fixtures.mintA);
    await input("#velti-send-amount", "0.5");
    await click("Send 0.5 SOL");

    // Navigate back while build is in flight -> stale build MUST be discarded
    await clickAria("Back to dashboard");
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

  it("saves auto-lock, odometer tempo, sound toggle, and HUD controls in 06 Settings", async () => {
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
    await clickAria("Settings");
    expect(container.textContent).toContain("Balance Tempo");
    expect(container.textContent).toContain("Sound Effects");
    expect(container.textContent).toContain("Side Panel");

    await click("Cinema");
    await click("30m");
    expect(messages()).toContainEqual({
      type: "SAVE_PREFERENCES",
      preferences: { ...fixtures.preferences, autoLockMinutes: 30 },
    });

    await clickAria("Open HUD");
    expect(messages()).toContainEqual({
      type: "SET_HUD_ACTIVE",
      active: true,
      tabId: 42,
    });

    await clickAria("Back to dashboard");
    const odo = container.querySelector<HTMLButtonElement>(
      '[data-testid="velti-odometer"]',
    );
    expect(odo?.getAttribute("data-tempo")).toBe("cinema");
  });
});
