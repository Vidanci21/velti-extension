import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PROD_HTTPS_ORIGIN = "https://api.velti.fun";
const PROD_WSS_ORIGIN = "wss://api.velti.fun";
const PROD_HOST_PERMISSION = `${PROD_HTTPS_ORIGIN}/*`;

const FORBIDDEN_HOST_PERMISSION_PATTERNS = [
  "http://",
  "ws://",
  "localhost",
  "127.0.0.1",
  "45.148.31.78",
  "nekrasov73.duckdns.org",
];

const FORBIDDEN_ASSET_SUBSTRINGS = [
  "http://45.148.31.78",
  "ws://45.148.31.78",
  "http://localhost:",
  "ws://localhost:",
  "http://127.0.0.1:",
  "ws://127.0.0.1:",
  "nekrasov73.duckdns.org",
  "@vite/client",
];

const TEXT_EXTENSIONS = new Set([".js", ".html", ".css", ".json"]);

// Upstream @solana/web3.js bundles a default parameter `address = "ws://localhost:8080"` on its
// internal WebSocket client constructor; ignore only that exact minified constructor signature
// so any actual dev URL anywhere else still fails the check.
const UPSTREAM_SOLANA_WS_DEFAULT =
  /constructor\([A-Za-z_$][\w$]*,[A-Za-z_$][\w$]*="ws:\/\/localhost:8080",\{autoconnect:/g;

function fail(message) {
  throw new Error(`[packageZip] ${message}`);
}

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.name.startsWith(".")) {
      fail(`Forbidden hidden file or directory in dist/: ${entry.name}`);
    }
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    } else {
      fail(`Unsupported file type in dist/: ${fullPath}`);
    }
  }
  return results;
}

function assertDistFile(distDir, relPath, label) {
  if (typeof relPath !== "string" || relPath.length === 0) {
    fail(`Missing ${label} path in dist/manifest.json`);
  }
  if (relPath.startsWith("/") || relPath.includes("..")) {
    fail(`Invalid relative path for ${label}: ${relPath}`);
  }
  const normalizedDist = resolve(distDir);
  const fullPath = resolve(distDir, relPath);
  if (
    !fullPath.startsWith(`${normalizedDist}/`) ||
    !existsSync(fullPath) ||
    !statSync(fullPath).isFile()
  ) {
    fail(`Referenced ${label} file missing in dist/: ${relPath}`);
  }
}

function main() {
  const extensionDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  const distDir = join(extensionDir, "dist");
  const pkg = JSON.parse(
    readFileSync(join(extensionDir, "package.json"), "utf8"),
  );
  const version = pkg?.version;
  if (typeof version !== "string" || !/^[0-9A-Za-z._-]+$/.test(version)) {
    fail(`Invalid package.json version: ${String(version)}`);
  }

  const zipName = `velti-extension-v${version}.zip`;
  const zipPath = join(extensionDir, zipName);

  console.log("[packageZip] Running TLS production build in-place (preserving dist/ folder for Chrome Reload)...");
  if (existsSync(distDir)) {
    for (const entry of readdirSync(distDir)) {
      rmSync(join(distDir, entry), { recursive: true, force: true });
    }
  }
  execFileSync("npm", ["run", "build"], {
    cwd: extensionDir,
    stdio: "inherit",
    env: { ...process.env, VITE_REQUIRE_TLS: "true" },
  });

  const manifestPath = join(distDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    fail("dist/manifest.json does not exist after build");
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  if (manifest.manifest_version !== 3) {
    fail(`Expected manifest_version === 3, got ${manifest.manifest_version}`);
  }
  if (typeof manifest.version !== "string" || manifest.version.length === 0) {
    fail("dist/manifest.json missing valid version");
  }
  if (manifest.version !== version) {
    fail(
      `Version mismatch: package.json (${version}) !== manifest.json (${manifest.version})`,
    );
  }

  const icons = Object.entries(manifest.icons ?? {});
  if (icons.length === 0) {
    fail("dist/manifest.json has no icons configured");
  }
  for (const [size, iconPath] of icons) {
    assertDistFile(distDir, iconPath, `icons[${size}]`);
  }

  assertDistFile(
    distDir,
    manifest.side_panel?.default_path ?? manifest.action?.default_popup,
    manifest.side_panel?.default_path
      ? "side_panel.default_path"
      : "action.default_popup",
  );
  assertDistFile(
    distDir,
    manifest.background?.service_worker,
    "background.service_worker",
  );

  for (const [idx, script] of (manifest.content_scripts ?? []).entries()) {
    for (const jsPath of script.js ?? []) {
      assertDistFile(distDir, jsPath, `content_scripts[${idx}].js`);
    }
    for (const cssPath of script.css ?? []) {
      assertDistFile(distDir, cssPath, `content_scripts[${idx}].css`);
    }
  }

  for (const [idx, war] of (
    manifest.web_accessible_resources ?? []
  ).entries()) {
    for (const resPath of war.resources ?? []) {
      assertDistFile(
        distDir,
        resPath,
        `web_accessible_resources[${idx}].resources`,
      );
    }
  }

  const hostPermissions = manifest.host_permissions;
  if (
    !Array.isArray(hostPermissions) ||
    !hostPermissions.includes(PROD_HOST_PERMISSION)
  ) {
    fail(
      `dist/manifest.json host_permissions must include ${PROD_HOST_PERMISSION}`,
    );
  }
  for (const entry of hostPermissions) {
    if (typeof entry !== "string") {
      fail(`Invalid host_permissions entry: ${String(entry)}`);
    }
    for (const forbidden of FORBIDDEN_HOST_PERMISSION_PATTERNS) {
      if (entry.toLowerCase().includes(forbidden)) {
        fail(
          `Forbidden host_permissions pattern (${forbidden}) in entry: ${entry}`,
        );
      }
    }
  }

  const files = collectFiles(distDir);
  let hasHttpsProd = false;
  let hasWssProd = false;

  for (const fullPath of files) {
    const relPath = relative(distDir, fullPath);
    const baseName = relPath.split("/").pop() ?? "";
    if (
      /\.map$/i.test(baseName) ||
      /^\.env/i.test(baseName) ||
      baseName === "preview.html"
    ) {
      fail(`Forbidden artifact in dist/: ${relPath}`);
    }
    const ext = extname(fullPath).toLowerCase();
    if (TEXT_EXTENSIONS.has(ext)) {
      const content = readFileSync(fullPath, "utf8");
      const sanitized =
        ext === ".js"
          ? content.replace(UPSTREAM_SOLANA_WS_DEFAULT, "constructor(")
          : content;
      for (const forbidden of FORBIDDEN_ASSET_SUBSTRINGS) {
        if (sanitized.includes(forbidden)) {
          fail(
            `Forbidden insecure/dev string (${forbidden}) found in dist/${relPath}`,
          );
        }
      }
      if (ext === ".js") {
        if (content.includes(PROD_HTTPS_ORIGIN)) hasHttpsProd = true;
        if (content.includes(PROD_WSS_ORIGIN)) hasWssProd = true;
      }
    }
  }

  if (!hasHttpsProd || !hasWssProd) {
    fail(
      `Built JS bundles must contain both ${PROD_HTTPS_ORIGIN} (found=${hasHttpsProd}) and ${PROD_WSS_ORIGIN} (found=${hasWssProd})`,
    );
  }

  rmSync(zipPath, { force: true });
  execFileSync("zip", ["-r", "-X", "-9", zipPath, "."], {
    cwd: distDir,
    stdio: "inherit",
  });

  const zipBytes = statSync(zipPath).size;
  const sha256 = createHash("sha256")
    .update(readFileSync(zipPath))
    .digest("hex");

  console.log("[packageZip] Validation passed.");
  console.log(`Archive: ${zipPath}`);
  console.log(`Files:   ${files.length}`);
  console.log(`Size:    ${zipBytes} bytes`);
  console.log(`SHA-256: ${sha256}`);
}

main();
