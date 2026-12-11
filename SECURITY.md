# Security Policy

## Local-First Custody Model

- All Solana private keys and 12-word recovery phrases are generated and encrypted locally in the browser using the Web Crypto API (`PBKDF2` + `AES-GCM-256`).
- Decrypted key material exists only in the MV3 Service Worker memory/session while unlocked and is cleared on lock or browser idle timeout.
- Content scripts injected into trading terminal pages contain zero cryptographic code and have no access to private keys.
- Every transaction returned by `api.velti.fun` is parsed and validated locally by `extension-client/src/wallet/txPolicy.ts` before signing.

## Reporting a Vulnerability

If you discover a security issue, please email **support@velti.fun** with reproduction details before opening a public issue.
