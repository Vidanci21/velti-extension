import type {
  BuildTxRequest,
  GuardServerEvent,
  GuardSubscribeMessage,
  GuardUnsubscribeMessage,
  GuardUpdatePositionLevelsMessage,
  SimulateRugRequest,
} from "../../../shared-contracts/api-types";

/**
 * Layer 1 (Content Script / HUD) <-> Layer 2 (Background Service Worker) protocol.
 * MUST remain strictly zero-crypto and zero-dependency (no @solana/web3.js, buffer, react, or wallet imports).
 */

export interface WalletStatusData {
  readonly exists: boolean;
  readonly unlocked: boolean;
  readonly publicKey: string | null;
  readonly wsConnected: boolean;
  readonly hasMnemonic?: boolean;
  readonly hudActive?: boolean;
  readonly activeHudTabId?: number | null;
  readonly autoLockMinutes?: number;
  readonly autoLockState: "armed" | "paused_active_guards" | "disabled";
  readonly activeGuardCount: number;
  readonly unlockedAt: number | null;
}

export interface SignedTxResult {
  readonly signature: string;
  readonly signedTxBase64: string;
  readonly mode: "mock" | "live";
  readonly confirmationPending?: boolean;
  readonly confirmationError?: string;
}

export interface GuardExecution {
  readonly status: "signed" | "locked" | "failed";
  readonly mode: "mock" | "live";
  readonly signature?: string;
  readonly error?: string;
}

export interface HudTokenPosition {
  readonly sol: number;
  readonly token: number;
  readonly tokenUsd: number;
  readonly solPriceUsd?: number;
  readonly investedSol?: number;
  readonly entryPriceUsd?: number;
  readonly paper?: boolean;
}

export const PAPER_STORAGE_KEY = "velti_paper_state_v1";

export interface PaperStateSnapshot {
  readonly enabled: boolean;
  readonly startingSol: number;
  readonly solBalance: number;
}

export interface PaperTradeResult {
  readonly signature: string;
  readonly solBalance: number;
  readonly tokens: number;
  readonly investedSol: number;
  readonly entryPriceUsd: number | null;
  readonly execPriceUsd: number;
  readonly feeSol: number;
}

export type HudRuntimeRequest =
  | {
      type:
        | "GET_WALLET_STATUS"
        | "GET_ACTIVE_ALERTS"
        | "GET_PREFERENCES"
        | "GET_PAPER_STATE"
        | "CLOSE_HUD"
        | "TOUCH_ACTIVITY";
    }
  | {
      type: "SET_PAPER_CONFIG";
      enabled: boolean;
      startingSol?: number;
      reset?: boolean;
    }
  | {
      type: "PAPER_TRADE";
      mint: string;
      side: "buy" | "sell";
      platform: BuildTxRequest["platform"];
      amountSol?: number;
      sellPct?: number;
      slippageBps: number;
      priorityFeeLamports?: number;
      jitoTipLamports?: number;
      priceUsd?: number;
    }
  | {
      type: "SIGN_AND_SEND_TX";
      requestId: string;
      unsignedTxBase64: string;
      mode?: "mock" | "live";
      maxSolOutflowLamports?: string;
      mint?: string;
      side?: "buy" | "sell";
      platform?: BuildTxRequest["platform"];
      grossVolumeUsd?: number;
      appliedTierBps?: number;
      feeUsd?: number;
      referrerFeeUsd?: number;
    }
  | { type: "SUBSCRIBE_GUARD"; subscription: GuardSubscribeMessage }
  | {
      type: "UPDATE_GUARD_LEVELS";
      subscription: GuardUpdatePositionLevelsMessage;
    }
  | { type: "UNSUBSCRIBE_GUARD"; subscription: GuardUnsubscribeMessage }
  | { type: "API_BUILD_TX"; body: BuildTxRequest }
  | { type: "API_ANALYSIS"; mint: string; refresh?: boolean }
  | { type: "API_STATS"; wallet: string }
  | { type: "GET_TOKEN_POSITION"; mint: string }
  | { type: "API_SIMULATE_RUG"; body: SimulateRugRequest };

export type HudRuntimeBroadcast =
  | {
      type: "GUARD_EVENT_BROADCAST";
      event: GuardServerEvent;
      execution?: GuardExecution;
    }
  | {
      type: "SESSION_STATE_BROADCAST";
      unlocked: boolean;
      hudActive: boolean;
    };

export type HudRuntimeResponse<T = unknown> =
  | { ok: true; data?: T }
  | { ok: false; error: string };

const rec = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

export const isHudSessionStateBroadcast = (
  v: unknown,
): v is Extract<HudRuntimeBroadcast, { type: "SESSION_STATE_BROADCAST" }> =>
  rec(v) &&
  Object.keys(v).length === 3 &&
  v.type === "SESSION_STATE_BROADCAST" &&
  typeof v.unlocked === "boolean" &&
  typeof v.hudActive === "boolean";

export const isHudGuardEventBroadcast = (
  v: unknown,
): v is Extract<HudRuntimeBroadcast, { type: "GUARD_EVENT_BROADCAST" }> =>
  rec(v) &&
  v.type === "GUARD_EVENT_BROADCAST" &&
  rec(v.event) &&
  typeof v.event.type === "string";

export const sendHudMessage = <T = unknown>(m: HudRuntimeRequest): Promise<T> =>
  new Promise((res, rej) => {
    const E = "Reload tab (F5)",
      er = (x: string) => rej(new Error(x));
    try {
      const cr = chrome.runtime;
      cr.sendMessage(m, (r: HudRuntimeResponse<T> | undefined) => {
        const e = cr.lastError;
        if (e)
          er(/invalid/i.test(e.message ?? "") ? E : (e.message ?? "SW err"));
        else if (!r?.ok) er(r ? r.error : "No SW");
        else res(r.data as T);
      });
    } catch {
      er(E);
    }
  });
