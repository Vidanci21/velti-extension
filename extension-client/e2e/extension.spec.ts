import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";
import { PublicKey } from "@solana/web3.js";

const distPath = fileURLToPath(new URL("../dist", import.meta.url));

test("MV3 Velti side panel creates, backs up seed, locks and unlocks the same local Solana wallet without page errors", async () => {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${distPath}`,
      `--load-extension=${distPath}`,
    ],
  });
  const pageErrors: string[] = [];
  context.on("page", (page) =>
    page.on("pageerror", (error) => pageErrors.push(error.message)),
  );
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).hostname;
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    await context.setOffline(true);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const panelUrl = `chrome-extension://${extensionId}/src/popup/index.html`;
    const launcher = await context.newPage();
    await launcher.goto(panelUrl);
    await launcher.evaluate(() => {
      const btn = document.createElement("button");
      btn.id = "__e2e_open_side_panel";
      btn.textContent = "Open Side Panel";
      btn.addEventListener("click", async () => {
        const win = await chrome.windows.getCurrent();
        if (win.id !== undefined) {
          await chrome.sidePanel.open({ windowId: win.id });
        }
      });
      document.body.prepend(btn);
    });
    const sidePanelOpened = context.waitForEvent("page", {
      predicate: (p) => p !== launcher && p.url() === panelUrl,
      timeout: 5_000,
    });
    await launcher.click("#__e2e_open_side_panel");
    const page = await sidePanelOpened;
    await launcher.close();
    expect(await page.evaluate(() => chrome.tabs.getCurrent())).toBeUndefined();

    const password = `E2e!${randomBytes(18).toString("base64url")}`;
    expect(password.length).toBeGreaterThanOrEqual(12);

    await page
      .getByRole("button", { name: /Create New Wallet/i })
      .click();

    await page.locator("#velti-new-password").fill(password);
    await page.locator("#velti-confirm-password").fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    const openBtn = page.getByRole("button", {
      name: /Open Velti Vault/i,
    });
    await expect(openBtn).toBeDisabled();
    await page.getByText("I saved my recovery phrase offline").click();
    await expect(openBtn).toBeEnabled();
    await openBtn.click();

    await page
      .getByRole("button", { name: "Copy Solana address", exact: true })
      .click();
    const publicKey = await page.evaluate(() => navigator.clipboard.readText());
    expect(publicKey).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    const parsed = new PublicKey(publicKey);
    expect(parsed.toBase58()).toBe(publicKey);
    expect(PublicKey.isOnCurve(parsed.toBytes())).toBe(true);

    await page.getByRole("button", { name: "Lock", exact: true }).click();
    await expect(page.locator("#velti-unlock-password")).toBeVisible();

    await page.reload();
    await page.locator("#velti-unlock-password").fill(password);
    await page
      .getByRole("button", { name: /Unlock Vault/i })
      .click();

    await page
      .getByRole("button", { name: "Copy Solana address", exact: true })
      .click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      publicKey,
    );
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
  expect(pageErrors).toEqual([]);
});
