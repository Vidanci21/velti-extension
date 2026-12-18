import type {
  BuildSolanaTransferRequest,
  RegisterUserRequest,
  TradingPlatform,
} from "../../../shared-contracts/api-types";
import type {
  HudRuntimeBroadcast,
  HudRuntimeRequest,
  HudRuntimeResponse,
} from "./hudProtocol";

/**
 * Layer 3 (Popup) <-> Layer 2 (Background Service Worker) protocol.
 * Zero crypto / RPC / @solana/web3.js imports.
 */

export interface WalletPreferences {
  customTokens?: readonly string[];
  referralCode?: string;
  slippageBps: number;
  priorityFeeLamports: number;
  jitoTipLamports: number;
  maxSellProtocolFeeLamports?: number;
  autoLockMinutes?: number;
}

export interface SignedSolanaTransferResult {
  readonly txSignature: string;
  readonly confirmed: boolean;
  readonly explorerUrl: string;
  readonly mode: "mock" | "live";
}

export const TRADE_HISTORY_STORAGE_KEY = "velti_trade_history_v1";

export interface TradeHistoryEntry {
  readonly id: string;
  readonly mode: "paper" | "live";
  readonly side: "buy" | "sell";
  readonly mint: string;
  readonly symbol: string;
  readonly platform: TradingPlatform;
  readonly amountSol: number;
  readonly tokens: number;
  readonly priceUsd: number;
  readonly volumeUsd: number;
  readonly feeUsd: number;
  readonly savedUsd: number;
  readonly tierBps: number;
  readonly pnlSol?: number;
  readonly pnlPct?: number;
  readonly signature: string;
  readonly timestamp: number;
}

export type PopupOnlyRequest =
  | {
      type:
        | "LOCK_WALLET"
        | "DELETE_WALLET"
        | "API_HEALTH"
        | "GET_TRADE_HISTORY";
    }
  | {
      type: "CLEAR_TRADE_HISTORY";
      mode?: "paper" | "live";
    }
  | {
      type:
        | "CREATE_WALLET"
        | "UNLOCK_WALLET"
        | "EXPORT_PRIVATE_KEY"
        | "EXPORT_MNEMONIC";
      password: string;
    }
  | {
      type: "IMPORT_WALLET";
      input: string;
      password: string;
      overwrite?: boolean;
    }
  | { type: "SAVE_PREFERENCES"; preferences: WalletPreferences }
  | { type: "SET_HUD_ACTIVE"; active: boolean; tabId?: number }
  | {
      type: "ADD_CUSTOM_TOKEN" | "REMOVE_CUSTOM_TOKEN";
      address: string;
    }
  | { type: "API_BALANCES"; wallet: string }
  | { type: "API_SOL_BUILD_TRANSFER"; body: BuildSolanaTransferRequest }
  | { type: "SIGN_AND_SEND_SOL_TRANSFER"; requestId: string }
  | { type: "API_REGISTER"; body: RegisterUserRequest };

export type PopupRuntimeRequest = HudRuntimeRequest | PopupOnlyRequest;
export type PopupRuntimeBroadcast = HudRuntimeBroadcast;
export type PopupRuntimeResponse<T = unknown> = HudRuntimeResponse<T>;

export function sendPopupMessage<T = unknown>(
  message: PopupRuntimeRequest,
): Promise<T> {
  return new Promise((resolve, reject) =>
    chrome.runtime.sendMessage(
      message,
      (response: PopupRuntimeResponse<T> | undefined) => {
        if (chrome.runtime.lastError) {
          return reject(
            new Error(
              chrome.runtime.lastError.message ?? "Extension messaging error",
            ),
          );
        }
        if (!response) {
          return reject(new Error("No response from Velti service worker"));
        }
        if (!response.ok) return reject(new Error(response.error));
        resolve(response.data as T);
      },
    ),
  );
}
