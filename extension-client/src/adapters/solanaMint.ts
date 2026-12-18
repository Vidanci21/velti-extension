import { isValidSolanaPublicKey } from "../shared/base58";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
const IGN = new Set([
    "1".repeat(32),
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
    `ComputeBudget${"1".repeat(30)}`,
  ]),
  TIERS = [
    "[data-mint],[data-token-mint],[data-token-address]",
    "a[href*='solscan.io/token/'],a[href*='birdeye.so/token/']",
    "a[href*='pump.fun/coin/']",
  ],
  HREF_RE = /(?:token|coin)\/([1-9A-HJ-NP-Za-km-z]{32,44})(?=[/?#&]|$)/;
export const isSolanaMint = (c: string | null | undefined): c is string =>
  Boolean(c && !IGN.has(c) && isValidSolanaPublicKey(c));
export const validMint = (c: string | null | undefined, noWsol = false) =>
  isSolanaMint(c) && (!noWsol || c !== WSOL_MINT) ? c : null;
export function extractMintFromDom(
  doc: Document,
  noWsol = false,
): string | null {
  let fb: string | null = null,
    side: string | null = null;
  for (const sel of TIERS) {
    for (const n of doc.querySelectorAll(sel)) {
      const g = (k: string) => n.getAttribute(k),
        m = validMint(
          g("data-mint")?.trim() ||
            g("data-token-mint")?.trim() ||
            g("data-token-address")?.trim() ||
            g("href")?.match(HREF_RE)?.[1],
          noWsol,
        );
      if (!m) continue;
      if (m === WSOL_MINT) {
        fb ??= m;
        continue;
      }
      const r =
        typeof innerWidth < "u" && innerWidth > 900
          ? n.getBoundingClientRect()
          : 0;
      if (r && r.width > 0 && r.left < 260) side ??= m;
      else return m;
    }
    if (side) return side;
  }
  return fb;
}
