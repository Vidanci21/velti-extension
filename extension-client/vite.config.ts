import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.json";
import { endpointPermissions } from "./build/endpointPermissions";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const permissions = endpointPermissions(
    [
      env.VITE_API_URL ?? "https://nekrasov73.duckdns.org",
      env.VITE_WS_URL ?? "wss://nekrasov73.duckdns.org",
      env.VITE_RPC_URL ?? "https://api.mainnet-beta.solana.com",
    ],
    env.VITE_REQUIRE_TLS === "true",
  );
  return {
    plugins: [
      {
        name: "mv3-no-preload-helper",
        enforce: "pre",
        load(id) {
          if (id === "\0vite/preload-helper.js") {
            return "export const __vitePreload = (fn) => fn();";
          }
          return null;
        },
      },
      react(),
      crx({
        manifest: {
          ...manifest,
          host_permissions: [
            ...new Set([
              ...manifest.content_scripts.flatMap((script) => script.matches),
              ...permissions,
            ]),
          ],
        },
      }),
    ],
    server: {
      port: 5173,
      strictPort: true,
      hmr: {
        port: 5173,
      },
    },
    build: {
      target: "es2022",
      modulePreload: false,
    },
    resolve: { alias: { buffer: "buffer/" } },
  };
});
