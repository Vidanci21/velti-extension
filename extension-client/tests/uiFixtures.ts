import type {
  BuildTxResponse,
  HealthResponse,
  TokenAnalysisResponse,
  UserStatsResponse,
} from "../../shared-contracts/api-types";
import type { WalletStatusData } from "../src/shared/messages";
export const mintA = "9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU";
export const mintB = "So11111111111111111111111111111111111111112";
export const wallet = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const status: WalletStatusData = {
  exists: true,
  unlocked: true,
  publicKey: wallet,
  wsConnected: true,
  autoLockState: "armed",
  activeGuardCount: 0,
  unlockedAt: Date.now(),
};
export const health: HealthResponse = {
  status: "ok",
  service: "velti",
  version: "1",
  mode: "mock",
  uptimeSec: 1,
  postgres: "connected",
  redis: "connected",
  activeWsSessions: 1,
  timestamp: new Date().toISOString(),
};
export const preferences = {
  slippageBps: 123,
  priorityFeeLamports: 321,
  jitoTipLamports: 456,
  referralCode: "REF_ABC",
};
export const analysis = (
  mint: string,
  symbol = "TOKEN",
): TokenAnalysisResponse => ({
  mint,
  symbol,
  name: symbol,
  creatorWallet: wallet,
  creationSlot: 1,
  analyzedSlots: [1, 3],
  bundleSharePct: 2,
  bundledWalletsCount: 1,
  clusters: [],
  watchWallets: [],
  riskLevel: "LOW",
  liquidityUsd: 100,
  marketCapUsd: 1000,
  priceUsd: 1,
  cached: false,
  analyzedAt: new Date().toISOString(),
  mode: "mock",
});
export const stats: UserStatsResponse = {
  wallet,
  referralCode: "REF_ABC",
  referredBy: null,
  referralBoundAt: null,
  currentReferralSharePct: 15,
  referralDaysRemainingAt35: 0,
  cumulativeVolumeUsd: 1,
  currentTier: {
    code: "STARTER_65",
    bps: 65,
    minVolumeUsd: 0,
    label: "Starter",
  },
  nextTier: null,
  volumeToNextTierUsd: 0,
  totalFeesPaidUsd: 1,
  totalSavedUsd: 2,
  referralEarningsUsd: 0,
  activeReferralsCount: 0,
  tradesCount: 1,
};
export const built: BuildTxResponse = {
  requestId: "request1",
  mint: mintA,
  side: "buy",
  platform: "axiom",
  unsignedTxBase64: "AA==",
  recentBlockhash: wallet,
  estimatedOutAmount: "1",
  priceImpactPct: 0,
  feeBreakdown: {
    appliedTierCode: "STARTER_65",
    appliedTierBps: 65,
    platformBaseFeeBps: 95,
    grossVolumeUsd: 100,
    protocolFeeLamports: "100",
    protocolFeeUsd: 0.65,
    referrerSharePct: 0,
    referrerWallet: null,
    referrerFeeLamports: "0",
    treasuryFeeLamports: "100",
    jitoTipLamports: "456",
    savedVsPlatformUsd: 0.3,
  },
  mode: "mock",
};
