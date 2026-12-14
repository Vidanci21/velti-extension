import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// Chrome action popups start as CDP "other" targets. Attach them as Pages so
// wallet actions run in a genuine popup, with no sender.tab security bypass.
process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "extension.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  // Keep runtime artifacts outside the five-file worktree ownership boundary.
  outputDir: join(tmpdir(), `axiom-guard-playwright-${process.pid}`),
});
