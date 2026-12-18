import {
  type BuildTxRequest,
  FEE_TIER_CONFIGS,
  type FeeBreakdown,
  type GuardServerEvent,
  type GuardSubscribeMessage,
  type GuardUpdatePositionLevelsMessage,
  TRADING_PLATFORMS,
} from "../../../shared-contracts/api-types";
import { isStrongVaultPassword } from "../wallet/passwordPolicy";
import { isValidSolanaPublicKey } from "./base58";
import type {
  GuardExecution,
  HudRuntimeBroadcast,
  HudRuntimeResponse,
  HudTokenPosition,
  PaperStateSnapshot,
  PaperTradeResult,
  SignedTxResult,
  WalletStatusData,
} from "./hudProtocol";
import {
  type PopupRuntimeRequest,
  type SignedSolanaTransferResult,
  TRADE_HISTORY_STORAGE_KEY,
  type TradeHistoryEntry,
  type WalletPreferences,
} from "./popupProtocol";

export type {
  GuardExecution,
  HudRuntimeBroadcast,
  HudRuntimeResponse,
  HudTokenPosition,
  PaperStateSnapshot,
  PaperTradeResult,
  SignedSolanaTransferResult,
  SignedTxResult,
  TradeHistoryEntry,
  WalletPreferences,
  WalletStatusData,
};
export { TRADE_HISTORY_STORAGE_KEY };

export const DEFAULT_STARTER_FEE_BPS = FEE_TIER_CONFIGS[0]?.bps ?? 65;
export const MAX_PROTOCOL_TIER_BPS = FEE_TIER_CONFIGS.reduce(
  (max, tier) => Math.max(max, tier.bps),
  DEFAULT_STARTER_FEE_BPS,
);
export const DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS = 50_000_000;

export type RuntimeRequest = PopupRuntimeRequest;
export type RuntimeBroadcast = HudRuntimeBroadcast;
export type RuntimeResponse<T = unknown> = HudRuntimeResponse<T>;
export const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(v).every((k) => keys.includes(k));
const text = (v: unknown, max = 256): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const num = (
  v: unknown,
  min: number,
  max: number,
  integer = false,
): v is number =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  v >= min &&
  v <= max &&
  (!integer || Number.isSafeInteger(v));
export const isPublicKey = (v: unknown): v is string =>
  isValidSolanaPublicKey(v);
export function isCustomTokens(v: unknown): v is readonly string[] {
  return (
    Array.isArray(v) &&
    v.length <= 20 &&
    v.every(isPublicKey) &&
    new Set(v).size === v.length
  );
}
const platform = (v: unknown) => TRADING_PLATFORMS.some((p) => p === v);
const optional = (v: unknown, check: (v: unknown) => boolean) =>
  v === undefined || check(v);
const referral = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export const isBase64Transaction = (v: unknown): v is string =>
  text(v, 1644) &&
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v);
export function isBuildTxRequest(v: unknown): v is BuildTxRequest {
  return (
    record(v) &&
    exact(v, [
      "wallet",
      "mint",
      "side",
      "platform",
      "amountSol",
      "sellPct",
      "slippageBps",
      "priorityFeeLamports",
      "jitoTipLamports",
      "referralCode",
    ]) &&
    isPublicKey(v.wallet) &&
    isPublicKey(v.mint) &&
    platform(v.platform) &&
    num(v.slippageBps, 1, 5000, true) &&
    optional(v.priorityFeeLamports, (x) => num(x, 0, 100_000_000, true)) &&
    optional(v.jitoTipLamports, (x) => num(x, 0, 100_000_000, true)) &&
    optional(v.referralCode, referral) &&
    (v.side === "buy"
      ? num(v.amountSol, Number.MIN_VALUE, 1000) && v.sellPct === undefined
      : v.side === "sell" &&
        num(v.sellPct, 1, 100) &&
        v.amountSol === undefined)
  );
}
export function isWalletPreferences(v: unknown): v is WalletPreferences {
  return (
    record(v) &&
    exact(v, [
      "referralCode",
      "slippageBps",
      "priorityFeeLamports",
      "jitoTipLamports",
      "maxSellProtocolFeeLamports",
      "customTokens",
      "autoLockMinutes",
    ]) &&
    optional(v.customTokens, isCustomTokens) &&
    optional(v.referralCode, referral) &&
    optional(v.maxSellProtocolFeeLamports, (x) =>
      num(x, 0, 1_000_000_000, true),
    ) &&
    optional(v.autoLockMinutes, (x) => num(x, 0, 1440, true)) &&
    num(v.slippageBps, 1, 5000, true) &&
    num(v.priorityFeeLamports, 0, 100_000_000, true) &&
    num(v.jitoTipLamports, 0, 100_000_000, true)
  );
}
export function isGuardSubscription(v: unknown): v is GuardSubscribeMessage {
  return (
    record(v) &&
    exact(v, [
      "type",
      "wallet",
      "mint",
      "platform",
      "entryPriceUsd",
      "positionTokens",
      "antiRugEnabled",
      "trailingStopEnabled",
      "trailingStopPct",
      "takeProfitPct",
      "tpSellPct",
      "stopLossPriceUsd",
      "emergencySlippageBps",
      "priorityFeeLamports",
      "jitoTipLamports",
      "armedExitEnabled",
      "watchWallets",
      "slippageBps",
    ]) &&
    v.type === "SUBSCRIBE_POSITION" &&
    isPublicKey(v.wallet) &&
    isPublicKey(v.mint) &&
    platform(v.platform) &&
    num(v.entryPriceUsd, 0, Number.MAX_SAFE_INTEGER) &&
    optional(
      v.positionTokens,
      (x) =>
        typeof x === "string" &&
        x.length <= 41 &&
        /^\d+(?:\.\d+)?$/.test(x) &&
        x.replace(".", "").length <= 40,
    ) &&
    typeof v.antiRugEnabled === "boolean" &&
    typeof v.trailingStopEnabled === "boolean" &&
    num(v.trailingStopPct, 0.1, 100) &&
    optional(v.takeProfitPct, (x) => num(x, 0.1, 10000)) &&
    optional(v.tpSellPct, (x) => num(x, 1, 100)) &&
    optional(v.stopLossPriceUsd, (x) =>
      num(x, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER),
    ) &&
    optional(v.emergencySlippageBps, (x) => num(x, 1, 10000, true)) &&
    optional(v.priorityFeeLamports, (x) => num(x, 0, 100_000_000, true)) &&
    optional(v.jitoTipLamports, (x) => num(x, 0, 100_000_000, true)) &&
    optional(v.armedExitEnabled, (x) => typeof x === "boolean") &&
    optional(
      v.watchWallets,
      (x) => Array.isArray(x) && x.length <= 200 && x.every(isPublicKey),
    ) &&
    optional(v.slippageBps, (x) => num(x, 1, 5000, true))
  );
}
export function isGuardLevelsUpdate(
  v: unknown,
): v is GuardUpdatePositionLevelsMessage {
  return (
    record(v) &&
    exact(v, [
      "type",
      "wallet",
      "mint",
      "antiRugEnabled",
      "trailingStopEnabled",
      "trailingStopPct",
      "takeProfitPct",
      "tpSellPct",
      "stopLossPriceUsd",
      "emergencySlippageBps",
    ]) &&
    v.type === "UPDATE_POSITION_LEVELS" &&
    isPublicKey(v.wallet) &&
    isPublicKey(v.mint) &&
    optional(v.antiRugEnabled, (x) => typeof x === "boolean") &&
    optional(v.trailingStopEnabled, (x) => typeof x === "boolean") &&
    optional(v.trailingStopPct, (x) => num(x, 0.1, 100)) &&
    optional(v.takeProfitPct, (x) => x === null || num(x, 0.1, 10000)) &&
    optional(v.tpSellPct, (x) => num(x, 1, 100)) &&
    optional(
      v.stopLossPriceUsd,
      (x) => x === null || num(x, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER),
    ) &&
    optional(v.emergencySlippageBps, (x) => num(x, 1, 10000, true))
  );
}
const exitReason = (v: unknown) =>
  typeof v === "string" &&
  [
    "DEV_OR_BUNDLE_DUMP",
    "TRAILING_STOP",
    "TAKE_PROFIT",
    "STOP_LOSS",
    "SIMULATED_RUG",
  ].includes(v);
const lamports = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{1,20}$/.test(v) &&
  BigInt(v) <= 0xffff_ffff_ffff_ffffn;
export function isFeeBreakdown(v: unknown): v is FeeBreakdown {
  if (!record(v)) return false;
  return (
    exact(v, [
      "appliedTierCode",
      "appliedTierBps",
      "platformBaseFeeBps",
      "grossVolumeUsd",
      "protocolFeeLamports",
      "protocolFeeUsd",
      "referrerSharePct",
      "referrerWallet",
      "referrerFeeLamports",
      "treasuryFeeLamports",
      "jitoTipLamports",
      "savedVsPlatformUsd",
    ]) &&
    FEE_TIER_CONFIGS.some(
      (tier) =>
        tier.code === v.appliedTierCode && tier.bps === v.appliedTierBps,
    ) &&
    num(v.platformBaseFeeBps, 0, 10000, true) &&
    num(v.grossVolumeUsd, 0, Number.MAX_SAFE_INTEGER) &&
    lamports(v.protocolFeeLamports) &&
    num(v.protocolFeeUsd, 0, Number.MAX_SAFE_INTEGER) &&
    v.protocolFeeUsd <= v.grossVolumeUsd &&
    num(v.referrerSharePct, 0, 100) &&
    (v.referrerWallet === null || isPublicKey(v.referrerWallet)) &&
    lamports(v.referrerFeeLamports) &&
    lamports(v.treasuryFeeLamports) &&
    lamports(v.jitoTipLamports) &&
    num(v.savedVsPlatformUsd, 0, Number.MAX_SAFE_INTEGER) &&
    (v.referrerWallet !== null || v.referrerFeeLamports === "0") &&
    BigInt(v.referrerFeeLamports) + BigInt(v.treasuryFeeLamports) ===
      BigInt(v.protocolFeeLamports)
  );
}
export function isRuntimeRequest(v: unknown): v is RuntimeRequest {
  if (!record(v) || typeof v.type !== "string") return false;
  switch (v.type) {
    case "GET_WALLET_STATUS":
    case "LOCK_WALLET":
    case "DELETE_WALLET":
    case "GET_ACTIVE_ALERTS":
    case "GET_PREFERENCES":
    case "GET_PAPER_STATE":
    case "GET_TRADE_HISTORY":
    case "API_HEALTH":
    case "CLOSE_HUD":
    case "TOUCH_ACTIVITY":
      return exact(v, ["type"]);
    case "CLEAR_TRADE_HISTORY":
      return (
        exact(v, ["type", "mode"]) &&
        optional(v.mode, (x) => x === "paper" || x === "live")
      );
    case "SET_PAPER_CONFIG":
      return (
        exact(v, ["type", "enabled", "startingSol", "reset"]) &&
        typeof v.enabled === "boolean" &&
        optional(v.startingSol, (x) => num(x, 0.01, 100_000)) &&
        optional(v.reset, (x) => typeof x === "boolean")
      );
    case "PAPER_TRADE":
      return (
        exact(v, [
          "type",
          "mint",
          "side",
          "platform",
          "amountSol",
          "sellPct",
          "slippageBps",
          "priorityFeeLamports",
          "jitoTipLamports",
          "priceUsd",
        ]) &&
        isPublicKey(v.mint) &&
        platform(v.platform) &&
        num(v.slippageBps, 1, 5000, true) &&
        optional(v.priorityFeeLamports, (x) => num(x, 0, 100_000_000, true)) &&
        optional(v.jitoTipLamports, (x) => num(x, 0, 100_000_000, true)) &&
        optional(v.priceUsd, (x) => num(x, 0, Number.MAX_SAFE_INTEGER)) &&
        (v.side === "buy"
          ? num(v.amountSol, Number.MIN_VALUE, 100_000) &&
            v.sellPct === undefined
          : v.side === "sell" &&
            num(v.sellPct, 1, 100) &&
            v.amountSol === undefined)
      );
    case "CREATE_WALLET":
    case "UNLOCK_WALLET":
    case "EXPORT_PRIVATE_KEY":
    case "EXPORT_MNEMONIC":
      return (
        exact(v, ["type", "password"]) &&
        text(v.password, 1024) &&
        (v.type !== "CREATE_WALLET" || isStrongVaultPassword(v.password))
      );
    case "IMPORT_WALLET":
      return (
        exact(v, ["type", "input", "password", "overwrite"]) &&
        text(v.input, 2048) &&
        text(v.password, 1024) &&
        isStrongVaultPassword(v.password) &&
        optional(v.overwrite, (x) => typeof x === "boolean")
      );
    case "SIGN_AND_SEND_TX":
      return (
        exact(v, [
          "type",
          "requestId",
          "unsignedTxBase64",
          "mode",
          "maxSolOutflowLamports",
          "mint",
          "side",
          "platform",
          "grossVolumeUsd",
          "appliedTierBps",
          "feeUsd",
          "referrerFeeUsd",
        ]) &&
        text(v.requestId, 128) &&
        isBase64Transaction(v.unsignedTxBase64) &&
        optional(v.mode, (x) => x === "mock" || x === "live") &&
        optional(
          v.maxSolOutflowLamports,
          (x) => typeof x === "string" && /^\d{1,20}$/.test(x),
        ) &&
        optional(v.mint, isPublicKey) &&
        optional(v.side, (x) => x === "buy" || x === "sell") &&
        optional(v.platform, platform) &&
        optional(v.grossVolumeUsd, (x) => num(x, 0, Number.MAX_SAFE_INTEGER)) &&
        optional(v.appliedTierBps, (x) => num(x, 0, 10000, true)) &&
        optional(v.feeUsd, (x) => num(x, 0, Number.MAX_SAFE_INTEGER)) &&
        optional(v.referrerFeeUsd, (x) => num(x, 0, Number.MAX_SAFE_INTEGER))
      );
    case "SUBSCRIBE_GUARD":
      return (
        exact(v, ["type", "subscription"]) &&
        isGuardSubscription(v.subscription)
      );
    case "UPDATE_GUARD_LEVELS":
      return (
        exact(v, ["type", "subscription"]) &&
        isGuardLevelsUpdate(v.subscription)
      );
    case "UNSUBSCRIBE_GUARD":
      return (
        exact(v, ["type", "subscription"]) &&
        record(v.subscription) &&
        exact(v.subscription, ["type", "wallet", "mint"]) &&
        v.subscription.type === "UNSUBSCRIBE_POSITION" &&
        isPublicKey(v.subscription.wallet) &&
        isPublicKey(v.subscription.mint)
      );
    case "SAVE_PREFERENCES":
      return (
        exact(v, ["type", "preferences"]) && isWalletPreferences(v.preferences)
      );
    case "SET_HUD_ACTIVE":
      return (
        exact(v, ["type", "active", "tabId"]) &&
        typeof v.active === "boolean" &&
        optional(v.tabId, (x) => num(x, 0, Number.MAX_SAFE_INTEGER, true))
      );
    case "API_BUILD_TX":
      return exact(v, ["type", "body"]) && isBuildTxRequest(v.body);
    case "ADD_CUSTOM_TOKEN":
    case "REMOVE_CUSTOM_TOKEN":
      return exact(v, ["type", "address"]) && isPublicKey(v.address);
    case "API_BALANCES":
      return exact(v, ["type", "wallet"]) && isPublicKey(v.wallet);
    case "API_ANALYSIS":
      return (
        exact(v, ["type", "mint", "refresh"]) &&
        optional(v.refresh, (x) => typeof x === "boolean") &&
        isPublicKey(v.mint)
      );
    case "API_STATS":
      return exact(v, ["type", "wallet"]) && isPublicKey(v.wallet);
    case "GET_TOKEN_POSITION":
      return exact(v, ["type", "mint"]) && isPublicKey(v.mint);
    case "API_REGISTER":
      return (
        exact(v, ["type", "body"]) &&
        record(v.body) &&
        exact(v.body, ["wallet", "referralCodeUsed"]) &&
        isPublicKey(v.body.wallet) &&
        optional(v.body.referralCodeUsed, referral)
      );
    case "API_SIMULATE_RUG":
      return (
        exact(v, ["type", "body"]) &&
        record(v.body) &&
        exact(v.body, ["mint", "wallet", "dumpPct", "triggerReason"]) &&
        isPublicKey(v.body.mint) &&
        optional(v.body.wallet, isPublicKey) &&
        optional(v.body.dumpPct, (x) => num(x, 0, 100)) &&
        optional(v.body.triggerReason, exitReason)
      );
    case "API_SOL_BUILD_TRANSFER":
      return (
        exact(v, ["type", "body"]) &&
        record(v.body) &&
        exact(v.body, [
          "wallet",
          "recipient",
          "amountHuman",
          "tokenMint",
          "priorityFeeLamports",
        ]) &&
        isPublicKey(v.body.wallet) &&
        isPublicKey(v.body.recipient) &&
        typeof v.body.amountHuman === "string" &&
        v.body.amountHuman.length > 0 &&
        v.body.amountHuman.length <= 40 &&
        /^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(v.body.amountHuman) &&
        /[1-9]/.test(v.body.amountHuman) &&
        optional(v.body.tokenMint, isPublicKey) &&
        optional(v.body.priorityFeeLamports, (x) =>
          num(x, 0, 100_000_000, true),
        )
      );
    case "SIGN_AND_SEND_SOL_TRANSFER":
      return exact(v, ["type", "requestId"]) && text(v.requestId, 128);
    default:
      return false;
  }
}
export function isGuardServerEvent(v: unknown): v is GuardServerEvent {
  if (!record(v)) return false;
  if (v.type === "PONG")
    return (
      exact(v, ["type", "clientTs", "serverTs"]) &&
      num(v.clientTs, 0, Number.MAX_SAFE_INTEGER, true) &&
      num(v.serverTs, 0, Number.MAX_SAFE_INTEGER, true)
    );
  if (!text(v.timestamp, 64) || !Number.isFinite(Date.parse(v.timestamp)))
    return false;
  switch (v.type) {
    case "AUTH_OK":
      return exact(v, ["type", "wallet", "timestamp"]) && isPublicKey(v.wallet);
    case "GUARD_WARNING":
      return (
        exact(v, ["type", "code", "message", "mint", "timestamp"]) &&
        text(v.code, 128) &&
        text(v.message, 2000) &&
        optional(v.mint, isPublicKey)
      );
    case "SUBSCRIBED":
    case "LEVELS_UPDATED":
      return (
        exact(
          v,
          v.type === "SUBSCRIBED"
            ? [
                "type",
                "sessionId",
                "wallet",
                "mint",
                "antiRugEnabled",
                "trailingStopEnabled",
                "trailingStopPct",
                "takeProfitPct",
                "tpSellPct",
                "stopLossPriceUsd",
                "timestamp",
              ]
            : [
                "type",
                "wallet",
                "mint",
                "antiRugEnabled",
                "trailingStopEnabled",
                "trailingStopPct",
                "takeProfitPct",
                "tpSellPct",
                "stopLossPriceUsd",
                "emergencySlippageBps",
                "timestamp",
              ],
        ) &&
        (v.type !== "SUBSCRIBED" || text(v.sessionId)) &&
        isPublicKey(v.wallet) &&
        isPublicKey(v.mint) &&
        typeof v.antiRugEnabled === "boolean" &&
        typeof v.trailingStopEnabled === "boolean" &&
        num(v.trailingStopPct, 0.1, 100) &&
        optional(v.takeProfitPct, (x) => num(x, 0.1, 10000)) &&
        optional(v.stopLossPriceUsd, (x) =>
          num(x, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER),
        ) &&
        (v.type === "SUBSCRIBED"
          ? optional(v.tpSellPct, (x) => num(x, 1, 100))
          : num(v.tpSellPct, 1, 100) &&
            num(v.emergencySlippageBps, 1, 10000, true))
      );
    case "PRICE_TICK":
      return (
        exact(v, [
          "type",
          "wallet",
          "mint",
          "priceUsd",
          "marketCapUsd",
          "peakPriceUsd",
          "pnlPct",
          "devHoldingPct",
          "timestamp",
        ]) &&
        isPublicKey(v.wallet) &&
        isPublicKey(v.mint) &&
        num(v.priceUsd, 0, Number.MAX_SAFE_INTEGER) &&
        num(v.marketCapUsd, 0, Number.MAX_SAFE_INTEGER) &&
        num(v.peakPriceUsd, 0, Number.MAX_SAFE_INTEGER) &&
        num(v.pnlPct, -100, Number.MAX_SAFE_INTEGER) &&
        num(v.devHoldingPct, 0, 100)
      );
    case "PREPARE_ARMED_EXIT":
      return (
        exact(v, [
          "type",
          "armId",
          "wallet",
          "mint",
          "platform",
          "sellPct",
          "slippageBps",
          "unsignedTxBase64",
          "recentBlockhash",
          "expiresAt",
          "feeBreakdown",
          "timestamp",
        ]) &&
        text(v.armId, 128) &&
        isPublicKey(v.wallet) &&
        isPublicKey(v.mint) &&
        platform(v.platform) &&
        v.sellPct === 100 &&
        num(v.slippageBps, 1, 10000, true) &&
        isBase64Transaction(v.unsignedTxBase64) &&
        isPublicKey(v.recentBlockhash) &&
        text(v.expiresAt, 64) &&
        Number.isFinite(Date.parse(v.expiresAt)) &&
        Date.parse(v.expiresAt) > Date.parse(v.timestamp) &&
        isFeeBreakdown(v.feeBreakdown)
      );
    case "EXECUTE_AUTO_EXIT":
    case "FIRE_ARMED_EXIT":
      return (
        exact(
          v,
          v.type === "EXECUTE_AUTO_EXIT"
            ? [
                "type",
                "alertId",
                "wallet",
                "mint",
                "platform",
                "reason",
                "triggerDetail",
                "dumpPct",
                "currentPriceUsd",
                "sellPct",
                "unsignedTxBase64",
                "recentBlockhash",
                "feeBreakdown",
                "timestamp",
              ]
            : [
                "type",
                "alertId",
                "armId",
                "wallet",
                "mint",
                "platform",
                "reason",
                "triggerDetail",
                "dumpPct",
                "currentPriceUsd",
                "timestamp",
              ],
        ) &&
        isPublicKey(v.wallet) &&
        isPublicKey(v.mint) &&
        platform(v.platform) &&
        text(v.alertId, 128) &&
        exitReason(v.reason) &&
        typeof v.triggerDetail === "string" &&
        v.triggerDetail.length <= 2000 &&
        num(v.dumpPct, 0, 100) &&
        num(v.currentPriceUsd, 0, Number.MAX_SAFE_INTEGER) &&
        (v.type === "EXECUTE_AUTO_EXIT"
          ? num(v.sellPct, 1, 100) &&
            isBase64Transaction(v.unsignedTxBase64) &&
            isPublicKey(v.recentBlockhash) &&
            optional(v.feeBreakdown, isFeeBreakdown)
          : text(v.armId, 128))
      );
    default:
      return false;
  }
}
export function isSessionStateBroadcast(
  v: unknown,
): v is Extract<RuntimeBroadcast, { type: "SESSION_STATE_BROADCAST" }> {
  return (
    record(v) &&
    exact(v, ["type", "unlocked", "hudActive"]) &&
    v.type === "SESSION_STATE_BROADCAST" &&
    typeof v.unlocked === "boolean" &&
    typeof v.hudActive === "boolean"
  );
}
export function sendRuntimeMessage<T = unknown>(
  message: RuntimeRequest,
): Promise<T> {
  return new Promise((resolve, reject) =>
    chrome.runtime.sendMessage(
      message,
      (response: RuntimeResponse<T> | undefined) => {
        if (chrome.runtime.lastError)
          return reject(
            new Error(
              chrome.runtime.lastError.message ?? "Extension messaging error",
            ),
          );
        if (!response)
          return reject(new Error("No response from Velti service worker"));
        if (!response.ok) return reject(new Error(response.error));
        resolve(response.data as T);
      },
    ),
  );
}
