# Velti

Fast, lightweight open-core Chrome extension for Solana trading terminals.

Website: https://velti.fun  
Privacy Policy: https://velti.fun/privacy  
Terms of Service: https://velti.fun/terms  
Support: https://velti.fun/support · support@velti.fun

## Overview

Velti injects an isolated trading HUD into 9 Solana trading terminals (`Axiom`, `GMGN`, `Fomo`, `Terminal`, `Padre`, `Photon`, `BullX`, `DexScreener`, `Pump.fun`) with:

- Local non-custodial Solana wallet (`PBKDF2` + `AES-GCM-256` via Web Crypto)
- Paper Trading mode with virtual SOL balance, simulated fills, and live/paper trade history
- Low-fee swap execution (0.30%–0.65% volume tiers; 0% protocol fee on direct transfers)
- Local pre-signed Anti-Rug protection with strict `txPolicy.ts` invariants
- Lightweight injected closed Shadow DOM HUD (`<30 KB`) with strict 3-layer MV3 isolation

## Architecture & Security Audit Guide

This repository contains the complete client-side extension source (`extension-client/`) and API type contracts (`shared-contracts/`) so users and security researchers can verify how keys and transactions are handled.

Key files to inspect:

- `extension-client/src/wallet/crypto.ts` — BIP-39 / SLIP-0010 Ed25519 key derivation and local `PBKDF2` + `AES-GCM-256` encryption
- `extension-client/src/wallet/keystore.ts` — Local `chrome.storage.local` encrypted vault persistence
- `extension-client/src/wallet/txPolicy.ts` — Pre-signing transaction policy checks (program allowlists, outflow caps, transfer validation)
- `extension-client/src/background/paperEngine.ts` — Local paper trading engine and trade history ledger
- `extension-client/src/shared/apiClient.ts` — All outbound HTTP calls to `https://api.velti.fun`
- `extension-client/src/background/wsGuardClient.ts` — WebSocket client (`wss://api.velti.fun/ws/guard`)
- `extension-client/manifest.json` — Exact Chrome MV3 permissions and host allowlist

Private keys, seed phrases, and vault passwords never leave the browser. Only your public wallet address, active token mints, and locally signed transactions are sent to `api.velti.fun`.

## Reproducible Build

Requirements: Node.js 22+

```bash
cd extension-client
npm ci
npm run typecheck
npm test
npm run build
```

The production Chrome Web Store bundle is generated in `extension-client/dist/` and checked against the `<30 KB` content-script size gate automatically.

### Release Checksum (`v0.2.0`)

- Package: `velti-extension-v0.2.0.zip` (`317,454` bytes, 18 files)
- SHA-256: `ecf42d509d36a241dfbb2512ce5bd1a492161d4dc912791cbbce45e23b0bc488`
- Recommendation: Start with Paper Trading mode or use a dedicated Solana trading wallet rather than your primary cold storage wallet.

## License

MIT — see [LICENSE](./LICENSE).
