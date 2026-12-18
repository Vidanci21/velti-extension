/**
 * Velti v2 — HUD & WebSocket /ws/guard Type Contracts
 * Type-only imports from ./constants.js — zero runtime footprint.
 */

import type {
  FeeTierCode,
  FeeTierConfig,
  RiskLevel,
  TradingPlatform,
} from "./constants.js";

export interface BundledCluster {
  readonly funderWallet: string;
  readonly wallets: readonly string[];
  readonly totalBoughtSol: number;
  readonly supplySharePct: number;
  readonly slotsObserved: readonly number[];
}

export interface TokenAnalysisResponse {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly creatorWallet: string;
  readonly creationSlot: number;
  readonly analyzedSlots: readonly [number, number];
  readonly bundleSharePct: number;
  readonly bundledWalletsCount: number;
  readonly clusters: readonly BundledCluster[];
  readonly watchWallets: readonly string[];
  readonly riskLevel: RiskLevel;
  readonly liquidityUsd: number;
  readonly marketCapUsd: number;
  readonly priceUsd: number;
  readonly cached: boolean;
  readonly analyzedAt: string;
  readonly mode: "mock" | "live";
  readonly analysisScope?: "creation" | "recent_fallback" | "metadata_only";
}

export type TradeSide = "buy" | "sell";

export interface FeeBreakdown {
  readonly appliedTierCode: FeeTierCode;
  readonly appliedTierBps: number;
  readonly platformBaseFeeBps: number;
  readonly grossVolumeUsd: number;
  readonly protocolFeeLamports: string;
  readonly protocolFeeUsd: number;
  readonly referrerSharePct: number;
  readonly referrerWallet: string | null;
  readonly referrerFeeLamports: string;
  readonly treasuryFeeLamports: string;
  readonly jitoTipLamports: string;
  readonly savedVsPlatformUsd: number;
}

export interface UserStatsResponse {
  readonly wallet: string;
  readonly referralCode: string;
  readonly referredBy: string | null;
  readonly referralBoundAt: string | null;
  readonly currentReferralSharePct: number;
  readonly referralDaysRemainingAt35: number;
  readonly cumulativeVolumeUsd: number;
  readonly currentTier: FeeTierConfig;
  readonly nextTier: FeeTierConfig | null;
  readonly volumeToNextTierUsd: number;
  readonly totalFeesPaidUsd: number;
  readonly totalSavedUsd: number;
  readonly referralEarningsUsd: number;
  readonly activeReferralsCount: number;
  readonly tradesCount: number;
}

// ============================================================================
// WebSocket /ws/guard Contracts
// ============================================================================

export interface GuardSubscribeMessage {
  readonly type: "SUBSCRIBE_POSITION";
  readonly wallet: string;
  readonly mint: string;
  readonly platform: TradingPlatform;
  readonly entryPriceUsd: number;
  readonly positionTokens?: string;
  readonly antiRugEnabled: boolean;
  readonly trailingStopEnabled: boolean;
  readonly trailingStopPct: number;
  readonly takeProfitPct?: number;
  readonly tpSellPct?: number;
  readonly stopLossPriceUsd?: number;
  readonly emergencySlippageBps?: number;
  readonly priorityFeeLamports?: number;
  readonly jitoTipLamports?: number;
  readonly armedExitEnabled?: boolean;
  readonly watchWallets?: readonly string[];
  readonly slippageBps?: number;
}

export interface GuardUnsubscribeMessage {
  readonly type: "UNSUBSCRIBE_POSITION";
  readonly wallet: string;
  readonly mint: string;
}

export interface GuardPingMessage {
  readonly type: "PING";
  readonly clientTs: number;
}

export interface GuardAuthMessage {
  readonly type: "AUTH";
  readonly token: string;
}

export interface GuardUpdatePositionLevelsMessage {
  readonly type: "UPDATE_POSITION_LEVELS";
  readonly wallet: string;
  readonly mint: string;
  readonly antiRugEnabled?: boolean;
  readonly trailingStopEnabled?: boolean;
  readonly trailingStopPct?: number;
  readonly takeProfitPct?: number | null;
  readonly tpSellPct?: number;
  readonly stopLossPriceUsd?: number | null;
  readonly emergencySlippageBps?: number;
}

export type GuardClientMessage =
  | GuardSubscribeMessage
  | GuardUnsubscribeMessage
  | GuardPingMessage
  | GuardAuthMessage
  | GuardUpdatePositionLevelsMessage;

export type GuardExitTriggerReason =
  | "DEV_OR_BUNDLE_DUMP"
  | "TRAILING_STOP"
  | "TAKE_PROFIT"
  | "STOP_LOSS"
  | "SIMULATED_RUG";

export interface GuardSubscribedEvent {
  readonly type: "SUBSCRIBED";
  readonly sessionId: string;
  readonly wallet: string;
  readonly mint: string;
  readonly antiRugEnabled: boolean;
  readonly trailingStopEnabled: boolean;
  readonly trailingStopPct: number;
  readonly takeProfitPct?: number;
  readonly tpSellPct?: number;
  readonly stopLossPriceUsd?: number;
  readonly timestamp: string;
}

export interface GuardAuthOkEvent {
  readonly type: "AUTH_OK";
  readonly wallet: string;
  readonly timestamp: string;
}

export interface GuardLevelsUpdatedEvent {
  readonly type: "LEVELS_UPDATED";
  readonly wallet: string;
  readonly mint: string;
  readonly antiRugEnabled: boolean;
  readonly trailingStopEnabled: boolean;
  readonly trailingStopPct: number;
  readonly takeProfitPct?: number;
  readonly tpSellPct: number;
  readonly stopLossPriceUsd?: number;
  readonly emergencySlippageBps: number;
  readonly timestamp: string;
}

export interface GuardPriceTickEvent {
  readonly type: "PRICE_TICK";
  readonly wallet: string;
  readonly mint: string;
  readonly priceUsd: number;
  readonly marketCapUsd: number;
  readonly peakPriceUsd: number;
  readonly pnlPct: number;
  readonly devHoldingPct: number;
  readonly timestamp: string;
}

export interface GuardPrepareArmedExitEvent {
  readonly type: "PREPARE_ARMED_EXIT";
  readonly armId: string;
  readonly wallet: string;
  readonly mint: string;
  readonly platform: TradingPlatform;
  readonly sellPct: 100;
  readonly slippageBps: number;
  readonly unsignedTxBase64: string;
  readonly recentBlockhash: string;
  readonly expiresAt: string;
  readonly feeBreakdown: FeeBreakdown;
  readonly timestamp: string;
}

export interface GuardFireArmedExitEvent {
  readonly type: "FIRE_ARMED_EXIT";
  readonly alertId: string;
  readonly armId: string;
  readonly wallet: string;
  readonly mint: string;
  readonly platform: TradingPlatform;
  readonly reason: GuardExitTriggerReason;
  readonly triggerDetail: string;
  readonly dumpPct: number;
  readonly currentPriceUsd: number;
  readonly timestamp: string;
}

export interface GuardAutoExitEvent {
  readonly type: "EXECUTE_AUTO_EXIT";
  readonly alertId: string;
  readonly wallet: string;
  readonly mint: string;
  readonly platform: TradingPlatform;
  readonly reason: GuardExitTriggerReason;
  readonly triggerDetail: string;
  readonly dumpPct: number;
  readonly currentPriceUsd: number;
  readonly sellPct: number;
  readonly unsignedTxBase64: string;
  readonly recentBlockhash: string;
  readonly feeBreakdown?: FeeBreakdown;
  readonly timestamp: string;
}

export interface GuardWarningEvent {
  readonly type: "GUARD_WARNING";
  readonly code: string;
  readonly message: string;
  readonly mint?: string;
  readonly timestamp: string;
}

export interface GuardPongEvent {
  readonly type: "PONG";
  readonly clientTs: number;
  readonly serverTs: number;
}

export type GuardServerEvent =
  | GuardSubscribedEvent
  | GuardAuthOkEvent
  | GuardLevelsUpdatedEvent
  | GuardPriceTickEvent
  | GuardPrepareArmedExitEvent
  | GuardFireArmedExitEvent
  | GuardAutoExitEvent
  | GuardWarningEvent
  | GuardPongEvent;
