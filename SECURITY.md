# Security Policy

## Local-First Custody Model

- All Solana private keys and 12-word recovery phrases are generated and encrypted locally in the browser using the Web Crypto API (`PBKDF2` 310,000 iterations + `AES-GCM-256`).
- While unlocked, decrypted session state is held only in MV3 Service Worker memory / `chrome.storage.session` (RAM-only, never written to disk, inaccessible to web pages or content scripts) and is wiped on lock, browser close, or idle timeout.
- Content scripts injected into trading terminal pages contain zero cryptographic code and have no access to private keys.
- We recommend using a dedicated Solana trading wallet with only your active trading balance.

## Pre-Signing Transaction Policy (`txPolicy.ts`)

Every unsigned transaction returned by `api.velti.fun` is parsed and validated locally before signing (both for manual swaps in `tradeExecutor.ts` and pre-signed Anti-Rug exits in `guardManager.ts`):

- **Strict SOL Transfer Destination Allowlist**: Every top-level `SystemProgram.transfer` is restricted to resolved static accounts belonging strictly to:
  1. The user's own WSOL Associated Token Account (for buy swaps, capped at `amountSol`; `0` lamports allowed on sells and Anti-Rug exits).
  2. Velti's public protocol treasury (`GHrMp5KdgHnmB9K4ZmrNTgPbEjv9oRcnroBJ2w1w2JCc`) and optional referrer wallet, capped at `<= 65 bps`.
  3. The 8 official Jito tip accounts, capped at the user's approved `jitoTipLamports`.
  Any transfer to an unknown or third-party destination is rejected before signing.
- **Program & Authority Restrictions**: Only allowlisted Solana programs (System, ComputeBudget, Token, Token-2022, ATA, Memo, Jupiter v6, Pump.fun) are permitted; direct SPL token transfers, approvals, and authority changes are rejected.
- **Single-Use Builds**: Pending builds expire after 90 seconds and are deleted immediately before signing to prevent replay.
- **Zero-Fee Transfers**: Direct SOL/SPL withdrawals verify exact recipient binding, exact amount, and `0` protocol fee via `validateSolanaTransferPolicy`.

## Reporting a Vulnerability

If you discover a security issue, please email **support@velti.fun** with reproduction details before opening a public issue.
