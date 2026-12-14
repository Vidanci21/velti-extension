# Velti Chrome Extension (`extension-client/`, Open-Core)

Solana tactical trading HUD and non-custodial vault for nine trading terminals, built with **Chrome Manifest V3**, **React 19**, **TypeScript (`strict: true`)**, **Tailwind CSS**, **Vite**, **`@crxjs/vite-plugin`**, **`@solana/web3.js`**, and **`@scure/bip39`**.

## Open-Core Security Architecture

Velti splits responsibilities cleanly so users can verify client-side key custody line-by-line:

1. **Browser-Only Key Generation & Import** (`src/wallet/crypto.ts`):
   - A BIP-39 mnemonic derives a Solana (`Ed25519`) account, encrypted locally in `chrome.storage.local` via **PBKDF2 (SHA-256, 310,000 iterations) + AES-GCM-256**.
   - New vaults use version 3 with Solana-only authenticated metadata. Unlocking a legacy version 2 vault authenticates its original metadata verbatim, preserves its Solana key and recovery phrase, and saves version 3 before opening the signing session. Legacy vaults without a Solana key are rejected explicitly.
   - Legacy preferences migrate on read to a flat list of Solana custom token mints.
   - Private keys are **never** transmitted to any backend server, telemetry endpoint, or RPC node.
2. **Volatile Service Worker Signing** (`src/background/index.ts`, `src/wallet/txPolicy.ts`):
   - Unlocking decrypts key material strictly inside the Manifest V3 Background Service Worker's volatile memory (`Lock` wipes all keys immediately).
   - Strict policy validators check Solana program allowlists, recipient ownership, token authority changes, and SOL outflow limits before signing swaps, transfers, or guard exits.
3. **Closed Shadow DOM UI Isolation** (`src/content/index.ts`, `src/content/hudRuntime.ts`):
   - The in-page trading HUD mounts inside `#velti-shadow-host` using closed Shadow DOM (`mode: 'closed'`) so host DEX scripts cannot read HUD state or interfere with controls.

## Supported Trading Terminals (9 Platforms)

| Platform ID | Domain(s) | Baseline Fee Compared |
| --- | --- | --- |
| `axiom` | `axiom.trade` | `0.95%` (95 bps) |
| `gmgn` | `gmgn.ai` | `1.00%` (100 bps) |
| `fomo` | `fomo.family`, `app.fomo.family` | `1.00%` (100 bps) |
| `terminal` | `terminal.trade` | `1.00%` (100 bps) |
| `padre` | `trade.padre.gg` | `1.00%` (100 bps) |
| `photon` | `photon-sol.tinyastro.io` | `1.00%` (100 bps) |
| `bullx` | `neo.bullx.io` | `1.00%` (100 bps) |
| `dexscreener` | `dexscreener.com` | `1.00%` (100 bps) |
| `pumpfun` | `pump.fun` | `1.00%` (100 bps) |

## Instant Auto-Reload Development (`npm run dev`, CRXJS HMR)

You do **not** need to rebuild and re-load the extension on every edit:

1. Configure backend endpoints in `extension-client/.env` (see `.env.example`):
   ```env
   VITE_API_URL=https://api.velti.fun
   VITE_WS_URL=wss://api.velti.fun
   ```
2. Start the CRXJS Vite dev server (pinned to `localhost:5173`):
   ```bash
   cd extension-client
   npm install
   npm run dev
   ```
3. Load `extension-client/dist/` **once** in Chrome (`chrome://extensions`) or Brave (`brave://extensions`) with **Developer mode** enabled. Edits to `src/popup/**` and `src/content/**` reload automatically via HMR.

## Production Verification & ZIP Packaging

```bash
cd extension-client
npm run typecheck
npm test
npm run package
npx playwright test
```

`npm run package` runs a clean TLS-enforced build (`VITE_REQUIRE_TLS=true`), validates `dist/manifest.json` and bundled assets, and outputs `extension-client/velti-extension-v<version>.zip` ready for distribution or Chrome Web Store upload.
