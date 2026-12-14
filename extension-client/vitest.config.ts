import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    exclude: ["e2e/**", "node_modules/**"],
    // Vault KDF tests contend for CPU in CI and isolated worktrees.
    maxWorkers: 2,
  },
});
