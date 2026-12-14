/**
 * Axiom Guard v2 — Pure Solana-Only Constants & Enums
 * Zero runtime imports. Safe for ultra-light Content Script (<30 KB) and Service Worker.
 */

export type TradingPlatform =
  | "axiom"
  | "gmgn"
  | "fomo"
  | "terminal"
  | "padre"
  | "photon"
  | "bullx"
  | "dexscreener"
  | "pumpfun";

export const PRIORITY_TRADING_PLATFORMS: readonly TradingPlatform[] = [
  "axiom",
  "gmgn",
  "fomo",
  "terminal",
] as const;

export const TRADING_PLATFORMS: readonly TradingPlatform[] = [
  "axiom",
  "gmgn",
  "fomo",
  "terminal",
  "padre",
  "photon",
  "bullx",
  "dexscreener",
  "pumpfun",
] as const;

export const PLATFORM_LABELS: Readonly<Record<TradingPlatform, string>> = {
  axiom: "Axiom",
  gmgn: "GMGN",
  fomo: "Fomo",
  terminal: "Terminal",
  padre: "Padre",
  photon: "Photon",
  bullx: "BullX Neo",
  dexscreener: "DexScreener",
  pumpfun: "Pump.fun",
};

/**
 * Competitor baseline taker fee in basis points (bps) used to compute net user savings.
 * Axiom charges 0.95% (95 bps); GMGN, Fomo, Terminal, Padre, Photon, BullX, etc. charge 1.00% (100 bps).
 */
export const PLATFORM_BASE_FEE_BPS: Readonly<Record<TradingPlatform, number>> =
  {
    axiom: 95,
    gmgn: 100,
    fomo: 100,
    terminal: 100,
    padre: 100,
    photon: 100,
    bullx: 100,
    dexscreener: 100,
    pumpfun: 100,
  };

export interface SolanaChainConfig {
  readonly id: "solana";
  readonly label: string;
  readonly shortLabel: string;
  readonly nativeSymbol: "SOL";
  readonly nativeName: string;
  readonly nativeDecimals: 9;
  readonly explorerTxUrl: string;
  readonly defaultRpcUrl: string;
}

export const SOLANA_CHAIN_CONFIG: SolanaChainConfig = {
  id: "solana",
  label: "Solana",
  shortLabel: "SOL",
  nativeSymbol: "SOL",
  nativeName: "Solana",
  nativeDecimals: 9,
  explorerTxUrl: "https://solscan.io/tx/",
  defaultRpcUrl: "https://api.mainnet-beta.solana.com",
};

export interface CanonicalTokenConfig {
  readonly address: string;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly isStablecoin: boolean;
}

export const SOLANA_CANONICAL_STABLECOINS: readonly CanonicalTokenConfig[] = [
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    isStablecoin: true,
  },
  {
    address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    symbol: "USDT",
    name: "Tether USD",
    decimals: 6,
    isStablecoin: true,
  },
] as const;

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export type FeeTierCode = "STARTER_65" | "TRADER_45" | "WHALE_30";

export interface FeeTierConfig {
  readonly code: FeeTierCode;
  readonly bps: number;
  readonly minVolumeUsd: number;
  readonly label: string;
}

export const FEE_TIER_CONFIGS: readonly FeeTierConfig[] = [
  {
    code: "STARTER_65",
    bps: 65,
    minVolumeUsd: 0,
    label: "Starter (0.65%)",
  },
  {
    code: "TRADER_45",
    bps: 45,
    minVolumeUsd: 15_000,
    label: "Active Trader (0.45%)",
  },
  {
    code: "WHALE_30",
    bps: 30,
    minVolumeUsd: 100_000,
    label: "Whale (0.30%)",
  },
] as const;

export interface ReferralProgramConfig {
  readonly earlySharePct: number;
  readonly earlyWindowDays: number;
  readonly lifetimeSharePct: number;
}

export const REFERRAL_PROGRAM_CONFIG: ReferralProgramConfig = {
  earlySharePct: 35,
  earlyWindowDays: 90,
  lifetimeSharePct: 15,
};
