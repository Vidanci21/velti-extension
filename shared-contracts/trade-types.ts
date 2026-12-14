/**
 * Axiom Guard v2 — Solana Trade, Transfer, Relay, Balances & History Contracts
 */

import type { TradingPlatform } from "./constants.js";
import type {
  FeeBreakdown,
  TradeSide,
  UserStatsResponse,
} from "./hud-types.js";

export interface BuildTxRequest {
  readonly wallet: string;
  readonly mint: string;
  readonly side: TradeSide;
  readonly platform: TradingPlatform;
  /** For buy: SOL amount; for sell: percentage 1..100 or token amount */
  readonly amountSol?: number;
  readonly sellPct?: number;
  readonly slippageBps: number;
  readonly priorityFeeLamports?: number;
  readonly jitoTipLamports?: number;
  readonly referralCode?: string;
}

export interface BuildTxResponse {
  readonly requestId: string;
  readonly mint: string;
  readonly side: TradeSide;
  readonly platform: TradingPlatform;
  readonly unsignedTxBase64: string;
  readonly recentBlockhash: string;
  readonly estimatedOutAmount: string;
  readonly priceImpactPct: number;
  readonly feeBreakdown: FeeBreakdown;
  readonly mode: "mock" | "live";
}

export interface BuildSolanaTransferRequest {
  readonly wallet: string;
  readonly recipient: string;
  readonly amountHuman: string;
  /** Omit for native SOL; provide mint address for SPL / Token-2022 transfer. */
  readonly tokenMint?: string;
  readonly priorityFeeLamports?: number;
}

export interface BuildSolanaTransferResponse {
  readonly requestId: string;
  readonly chain: "solana";
  readonly wallet: string;
  readonly recipient: string;
  readonly tokenMint?: string;
  readonly tokenProgramId?: string;
  readonly decimals: number;
  readonly amountHuman: string;
  readonly rawAmount: string;
  readonly protocolFeeLamports: "0";
  readonly estimatedNetworkFeeLamports: string;
  readonly priorityFeeLamports: string;
  readonly createsRecipientAta: boolean;
  readonly unsignedTxBase64: string;
  readonly recentBlockhash: string;
  readonly mode: "mock" | "live";
}

export interface ConfirmTxRequest {
  readonly wallet: string;
  readonly txSignature: string;
  readonly mint: string;
  readonly side: TradeSide;
  readonly platform: TradingPlatform;
  readonly grossVolumeUsd: number;
  readonly appliedTierBps: number;
  readonly feeUsd: number;
  readonly referrerFeeUsd?: number;
}

export interface ConfirmTxResponse {
  readonly recorded: boolean;
  readonly duplicate: boolean;
  readonly txSignature: string;
  readonly stats: UserStatsResponse;
}

export type RelayChannel = "jito" | "rpc" | "dual";

export interface RelayTxRequest {
  readonly wallet: string;
  readonly signedTxBase64: string;
  readonly channel?: RelayChannel;
  readonly awaitConfirmation?: boolean;
}

export interface RelayTxResponse {
  readonly txSignature: string;
  readonly channel: RelayChannel;
  readonly bundleId?: string;
  readonly confirmed: boolean;
  readonly mode: "mock" | "live";
  readonly timestamp: string;
}

export interface UserTradeRecord {
  readonly id: number;
  readonly platform: TradingPlatform;
  readonly mint: string;
  readonly tradeVolumeUsd: number;
  readonly feeUsd: number;
  readonly savedUsd: number;
  readonly referrerFeeUsd: number;
  readonly tierBps: number;
  readonly txSignature: string | null;
  readonly createdAt: string;
}

export interface UserTradesResponse {
  readonly wallet: string;
  readonly trades: readonly UserTradeRecord[];
  readonly total: number;
}

export interface UserPositionRecord {
  readonly id: number;
  readonly mint: string;
  readonly platform: TradingPlatform;
  readonly entryPriceUsd: number;
  readonly peakPriceUsd: number;
  readonly positionTokens: string | null;
  readonly active: boolean;
  readonly createdAt: string;
}

export interface UserPositionsResponse {
  readonly wallet: string;
  readonly positions: readonly UserPositionRecord[];
}

export interface TokenBalanceItem {
  readonly address: string | null;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly rawBalance: string;
  readonly uiBalance: string;
  readonly priceUsd: number;
  readonly valueUsd: number;
  readonly isNative: boolean;
  readonly isStablecoin: boolean;
}

export interface SolanaBalancesResponse {
  readonly chain: "solana";
  readonly wallet: string;
  readonly nativeSymbol: "SOL";
  readonly totalUsd: number;
  readonly balances: readonly TokenBalanceItem[];
  readonly updatedAt: string;
  readonly mode: "mock" | "live";
}

export type ChainBalancesResponse = SolanaBalancesResponse;
