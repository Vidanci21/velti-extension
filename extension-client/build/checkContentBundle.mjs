import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HARD_CAP_BYTES = 30_720; // 30 KB
const TARGET_BYTES = 20_480; // 20 KB target

const FORBIDDEN_SOURCE_IMPORTS = [
  "@solana/web3.js",
  "buffer",
  "polyfills",
  "wallet/",
  "react",
  "react-dom",
  "shared/messages",
];

const FORBIDDEN_BUNDLE_MARKERS = [
  "react-dom",
  "@solana/web3.js",
  "__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED",
];

function fail(message) {
  console.error(`[checkContentBundle] ERROR: ${message}`);
  process.exit(1);
}

function collectSourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (
      entry.isFile() &&
      /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function extractModuleSpecifiers(source) {
  const clean = stripComments(source);
  const specs = [];
  const patterns = [
    /\b(?:import|export)\s*(?:[^"'`;]*?\bfrom\s*)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (const match of clean.matchAll(re)) {
      if (match[1]) specs.push(match[1]);
    }
  }
  return specs;
}

function isForbiddenSpecifier(spec) {
  for (const forbidden of FORBIDDEN_SOURCE_IMPORTS) {
    if (forbidden === "react" || forbidden === "react-dom" || forbidden === "buffer") {
      if (spec === forbidden || spec.startsWith(`${forbidden}/`)) return forbidden;
    } else if (spec.includes(forbidden)) {
      return forbidden;
    }
  }
  return null;
}

function scanSources(extensionDir) {
  const dirs = [
    join(extensionDir, "src", "content"),
    join(extensionDir, "src", "adapters"),
  ];
  for (const dir of dirs) {
    for (const file of collectSourceFiles(dir)) {
      const rel = relative(extensionDir, file);
      const src = readFileSync(file, "utf8");
      for (const spec of extractModuleSpecifiers(src)) {
        const hit = isForbiddenSpecifier(spec);
        if (hit) {
          fail(`Forbidden import "${spec}" (matched "${hit}") in ${rel}`);
        }
      }
    }
  }
}

function resolveDistReference(distDir, fromRel, rawRef) {
  const cleaned = rawRef.replace(/^\//, "");
  const normalizedDist = resolve(distDir);
  if (rawRef.startsWith(".")) {
    const joined = posix.normalize(posix.join(posix.dirname(fromRel), rawRef));
    const full = resolve(distDir, joined);
    if (full.startsWith(`${normalizedDist}/`) && existsSync(full)) {
      return relative(distDir, full).replaceAll("\\", "/");
    }
  }
  const direct = resolve(distDir, cleaned);
  if (direct.startsWith(`${normalizedDist}/`) && existsSync(direct)) {
    return relative(distDir, direct).replaceAll("\\", "/");
  }
  return null;
}

function extractDistRefs(jsSource) {
  const refs = new Set();
  for (const spec of extractModuleSpecifiers(jsSource)) {
    refs.add(spec);
  }
  const runtimeUrlRe = /chrome\.runtime\.getURL\(\s*["']([^"']+)["']\s*\)/g;
  for (const m of jsSource.matchAll(runtimeUrlRe)) {
    if (m[1]) refs.add(m[1]);
  }
  const assetQuoteRe = /["'](\.?\.?\/?assets\/[^"']+\.(?:js|mjs|css))["']/g;
  for (const m of jsSource.matchAll(assetQuoteRe)) {
    if (m[1]) refs.add(m[1]);
  }
  return [...refs];
}

function traceBundle(extensionDir) {
  const distDir = join(extensionDir, "dist");
  const manifestPath = join(distDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    fail("dist/manifest.json does not exist. Run vite build first.");
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const contentScripts = manifest.content_scripts ?? [];
  if (!Array.isArray(contentScripts) || contentScripts.length === 0) {
    fail("dist/manifest.json has no content_scripts entries.");
  }

  const queue = [];
  for (const entry of contentScripts) {
    for (const jsFile of entry.js ?? []) queue.push(jsFile);
    for (const cssFile of entry.css ?? []) queue.push(cssFile);
  }

  const visited = new Map();
  while (queue.length > 0) {
    const rel = queue.shift();
    if (!rel || visited.has(rel)) continue;
    const full = resolve(distDir, rel);
    if (!full.startsWith(`${resolve(distDir)}/`) || !existsSync(full)) {
      fail(`Reachable content script chunk missing in dist/: ${rel}`);
    }
    const bytes = statSync(full).size;
    const ext = extname(full).toLowerCase();
    const content = readFileSync(full, "utf8");
    visited.set(rel, { bytes, ext, content });

    if (ext === ".js" || ext === ".mjs") {
      for (const ref of extractDistRefs(content)) {
        const resolvedRel = resolveDistReference(distDir, rel, ref);
        if (resolvedRel && !visited.has(resolvedRel)) {
          queue.push(resolvedRel);
        }
      }
    }
  }

  let totalBytes = 0;
  console.log("[checkContentBundle] Reachable content script bundle breakdown:");
  for (const [rel, info] of visited.entries()) {
    totalBytes += info.bytes;
    console.log(
      `  - ${rel}: ${info.bytes} bytes (${(info.bytes / 1024).toFixed(2)} KB)`,
    );
    for (const marker of FORBIDDEN_BUNDLE_MARKERS) {
      if (info.content.includes(marker)) {
        fail(`Reachable content chunk ${rel} references forbidden "${marker}"`);
      }
    }
  }

  console.log(
    `[checkContentBundle] Total reachable size: ${totalBytes} bytes (${(totalBytes / 1024).toFixed(2)} KB) / cap ${HARD_CAP_BYTES} bytes (30.00 KB), target ${TARGET_BYTES} bytes (20.00 KB)`,
  );

  if (totalBytes >= HARD_CAP_BYTES) {
    fail(
      `Content script bundle size ${totalBytes} bytes meets or exceeds 30 KB cap (${HARD_CAP_BYTES} bytes)`,
    );
  }
}

function main() {
  const extensionDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  scanSources(extensionDir);
  traceBundle(extensionDir);
  console.log("[checkContentBundle] PASS");
}

main();
