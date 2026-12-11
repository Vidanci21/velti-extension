import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";
import { PublicKey } from "@solana/web3.js";

const distPath = fileURLToPath(new URL("../dist", import.meta.url));

test("MV3 minimal SOL popup creates, backs up seed, locks and unlocks the same local Solana wallet without page errors", async () => {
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
    const popupOpened = context.waitForEvent("page");
    await worker.evaluate(() => chrome.action.openPopup());
    const page = await popupOpened;
    await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
    expect(await page.evaluate(() => chrome.tabs.getCurrent())).toBeUndefined();

    const password = `E2e!${randomBytes(18).toString("base64url")}`;
    expect(password.length).toBeGreaterThanOrEqual(12);

    await expect(
      page.getByText("Create Isolated SOL Vault", { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Vault Password (min 8 chars)", { exact: true })
      .fill(password);
    await page.getByLabel("Confirm Password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Generate & Encrypt Vault", exact: true })
      .click();

    
    await expect(
      page.getByText("12-Word Recovery Phrase", { exact: true }),
    ).toBeVisible();
    const confirmBtn = page.getByRole("button", {
      name: "I Saved My Phrase",
      exact: true,
    });
    await expect(confirmBtn).toBeDisabled();
    await page
      .getByLabel("I saved my 12-word recovery phrase offline")
      .check();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    await expect(
      page.getByText("SOL Vault Balance", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Lifetime Savings", { exact: true })).toBeVisible();
    await expect(page.getByText(/35%\/90d → 15%/)).toBeVisible();

    await page
      .getByRole("button", { name: "Copy Solana address", exact: true })
      .click();
    const publicKey = await page.evaluate(() => navigator.clipboard.readText());
    expect(publicKey).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    const parsed = new PublicKey(publicKey);
    expect(parsed.toBase58()).toBe(publicKey);
    expect(PublicKey.isOnCurve(parsed.toBytes())).toBe(true);

    
    await page.getByRole("button", { name: "Deposit", exact: true }).click();
    await expect(page.getByText(publicKey, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(
      page.getByText("Withdraw SOL / SPL", { exact: true }),
    ).toBeVisible();

    
    await page
      .getByRole("button", { name: /Settings, Backup & Security/ })
      .click();
    await expect(
      page.getByText("Local Key Backup", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Session & Auto-Lock", { exact: true }),
    ).toBeVisible();

    
    await page.getByRole("button", { name: "Lock", exact: true }).click();
    await expect(
      page.getByText("Stored Public Address", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(`${publicKey.slice(0, 10)}...${publicKey.slice(-10)}`, {
        exact: true,
      }),
    ).toBeVisible();

    await page.reload();
    await page
      .getByLabel("Enter Vault Password to Unlock Signing", { exact: true })
      .fill(password);
    await page
      .getByRole("button", { name: "Unlock Vault", exact: true })
      .click();
    await expect(
      page.getByText("SOL Vault Balance", { exact: true }),
    ).toBeVisible();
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
