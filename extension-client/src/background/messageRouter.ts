import { resolveAdapter } from "../adapters";
import {
  isRuntimeRequest,
  isWalletPreferences,
  type RuntimeRequest,
  type RuntimeResponse,
} from "../shared/messages";
import type { ApiProxy } from "./apiProxy";
import type { PaperEngine } from "./paperEngine";
import type { PositionStore } from "./positionStore";
import type { SessionManager } from "./sessionManager";
import type { SolanaTransferExecutor } from "./solanaTransfer";
import type { BackgroundState } from "./state";
import type { TradeExecutor } from "./tradeExecutor";
import type { BackgroundDependencies, RequestSender } from "./types";
import type { WalletManager } from "./walletManager";

const PASSIVE_POLL_MESSAGES = new Set<RuntimeRequest["type"]>([
  "GET_WALLET_STATUS",
  "GET_PREFERENCES",
  "GET_PAPER_STATE",
  "GET_TRADE_HISTORY",
  "API_HEALTH",
  "API_ANALYSIS",
  "API_STATS",
  "API_BALANCES",
  "GET_TOKEN_POSITION",
  "GET_ACTIVE_ALERTS",
  "LOCK_WALLET",
  "DELETE_WALLET",
  "CLOSE_HUD",
]);
export const supportedUrl = (url: string): boolean => {
  try {
    return new URL(url).protocol === "https:" && resolveAdapter(url) !== null;
  } catch {
    return false;
  }
};
export class MessageRouter {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly wallet: WalletManager,
    private readonly api: ApiProxy,
    private readonly transfers: SolanaTransferExecutor,
    private readonly trades: TradeExecutor,
    private readonly positions: PositionStore,
    private readonly paper?: PaperEngine,
  ) {}

  async handle(
    value: unknown,
    sender: RequestSender,
  ): Promise<RuntimeResponse> {
    try {
      if (sender.id !== this.deps.extensionId)
        throw new Error("Untrusted message sender");
      await this.session.ensureHydrated();
      if (!isRuntimeRequest(value)) throw new Error("Invalid runtime request");
      const sensitive = [
        "CREATE_WALLET",
        "IMPORT_WALLET",
        "UNLOCK_WALLET",
        "LOCK_WALLET",
        "DELETE_WALLET",
        "EXPORT_PRIVATE_KEY",
        "EXPORT_MNEMONIC",
        "ADD_CUSTOM_TOKEN",
        "REMOVE_CUSTOM_TOKEN",
        "API_BALANCES",
        "API_SOL_BUILD_TRANSFER",
        "SIGN_AND_SEND_SOL_TRANSFER",
        "SAVE_PREFERENCES",
        "SET_HUD_ACTIVE",
        "TOUCH_ACTIVITY",
        "GET_TRADE_HISTORY",
        "CLEAR_TRADE_HISTORY",
        "SET_PAPER_CONFIG",
      ].includes(value.type);
      const popup = sender.url === this.deps.popupUrl && !sender.tab;
      if (sensitive && !popup)
        throw new Error("Operation requires trusted extension popup");
      if (!popup && (!sender.url || !supportedUrl(sender.url)))
        throw new Error("Unsupported sender origin");
      this.session.checkAutoLock();
      const data = await this.dispatch(value, sender);
      if (
        this.state.keypair &&
        !PASSIVE_POLL_MESSAGES.has(value.type) &&
        value.type !== "CREATE_WALLET" &&
        value.type !== "IMPORT_WALLET" &&
        value.type !== "UNLOCK_WALLET"
      ) {
        this.session.touchActivity();
      }
      await this.state.sessionPersistence;
      return { ok: true, data };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unknown service worker error",
      };
    }
  }

  private async dispatch(
    message: RuntimeRequest,
    sender: RequestSender,
  ): Promise<unknown> {
    switch (message.type) {
      case "GET_WALLET_STATUS":
        return this.wallet.getWalletStatus(sender);
      case "LOCK_WALLET":
        this.session.lock();
        return undefined;
      case "DELETE_WALLET":
        return this.wallet.deleteWallet();
      case "CREATE_WALLET":
      case "IMPORT_WALLET":
      case "UNLOCK_WALLET":
        return this.wallet.openWallet(message);
      case "EXPORT_PRIVATE_KEY":
      case "EXPORT_MNEMONIC":
        return this.wallet.exportWallet(message);
      case "ADD_CUSTOM_TOKEN":
      case "REMOVE_CUSTOM_TOKEN":
        return this.wallet.updatePreferences(message);
      case "API_BALANCES":
        return this.api.getBalances(message);
      case "API_SOL_BUILD_TRANSFER":
        return this.transfers.buildSolanaTransfer(message.body);
      case "SIGN_AND_SEND_SOL_TRANSFER":
        return this.transfers.signSolanaTransfer(message.requestId);
      case "GET_PREFERENCES": {
        const preferences = await this.deps.keystore.getPreferences();
        if (!isWalletPreferences(preferences))
          throw new Error("Invalid stored preferences");
        return preferences;
      }
      case "SAVE_PREFERENCES": {
        const pending = this.state.preferencePersistence
          .catch(() => undefined)
          .then(() => this.deps.keystore.savePreferences(message.preferences));
        this.state.preferencePersistence = pending.catch(() => undefined);
        await pending;
        this.state.autoLockMinutes = message.preferences.autoLockMinutes ?? 15;
        if (this.state.keypair) {
          this.session.touchActivity();
        }
        return undefined;
      }
      case "TOUCH_ACTIVITY":
        if (this.state.keypair) this.session.touchActivity();
        return undefined;
      case "SET_HUD_ACTIVE": {
        if (message.active) {
          this.session.identity();
          const tabId =
            message.tabId ??
            (await this.deps.getActiveSupportedTabId?.()) ??
            null;
          if (tabId === null) {
            throw new Error("Open a supported trading terminal tab first.");
          }
          this.state.activeHudTabId = tabId;
          this.session.touchActivity();
        } else {
          this.state.activeHudTabId = null;
        }
        await this.session.persistSession();
        await this.session.broadcastSession();
        return {
          hudActive: this.state.activeHudTabId !== null,
          activeHudTabId: this.state.activeHudTabId,
        };
      }
      case "CLOSE_HUD":
        if (!sender.tab || sender.tab.id === this.state.activeHudTabId) {
          this.state.activeHudTabId = null;
          await this.session.persistSession();
          await this.session.broadcastSession();
        }
        return undefined;
      case "API_HEALTH":
        return this.api.health();
      case "API_ANALYSIS":
        return this.deps.api.analysis(message.mint, message.refresh);
      case "API_STATS":
        return this.api.getStats(message.wallet);
      case "GET_TRADE_HISTORY":
        if (!this.paper) return [];
        return this.paper.getTradeHistory();
      case "CLEAR_TRADE_HISTORY":
        if (!this.paper) return [];
        return this.paper.clearTradeHistory(message.mode);
      case "GET_TOKEN_POSITION":
        return this.api.getTokenPosition(message.mint);
      case "GET_PAPER_STATE":
        if (!this.paper) throw new Error("Paper engine unavailable");
        return this.paper.getSnapshot();
      case "SET_PAPER_CONFIG": {
        if (!this.paper) throw new Error("Paper engine unavailable");
        await this.paper.ensureHydrated();
        const prevEnabled = this.paper.isEnabled();
        const nextSnap = await this.paper.setConfig({
          enabled: message.enabled,
          startingSol: message.startingSol,
          reset: message.reset,
        });
        if (prevEnabled !== nextSnap.enabled || message.reset) {
          await this.positions.clearPaperPositions();
        }
        if (nextSnap.enabled) {
          this.state.armedExits.clear();
          this.state.preparingExits.clear();
        }
        return nextSnap;
      }
      case "PAPER_TRADE": {
        if (!this.paper) throw new Error("Paper engine unavailable");
        const res = await this.paper.executeTrade({
          mint: message.mint,
          side: message.side,
          platform: message.platform,
          amountSol: message.amountSol,
          sellPct: message.sellPct,
          slippageBps: message.slippageBps,
          priorityFeeLamports: message.priorityFeeLamports,
          jitoTipLamports: message.jitoTipLamports,
          priceUsd: message.priceUsd,
        });
        if (message.side === "sell" && (message.sellPct ?? 0) >= 100) {
          await this.positions.afterSell(message.mint, 100);
        }
        return res;
      }
      case "API_REGISTER":
        this.session.identity(message.body.wallet);
        return this.api.authenticated(
          (token) => this.deps.api.register(message.body, token),
          message.body.wallet,
        );
      case "API_SIMULATE_RUG":
        this.session.requireWallet(message.body.wallet);
        return this.api.authenticated((token) =>
          this.deps.api.simulateRug(
            {
              ...message.body,
              wallet: this.session.requireWallet().publicKey.toBase58(),
            },
            token,
          ),
        );
      case "API_BUILD_TX":
        return this.trades.build(message.body);
      case "SIGN_AND_SEND_TX":
        return this.trades.sign(message);
      case "SUBSCRIBE_GUARD":
        return this.positions.subscribe(message);
      case "UNSUBSCRIBE_GUARD":
        return this.positions.unsubscribe(message);
      case "UPDATE_GUARD_LEVELS":
        return this.positions.updateLevels(message);
      case "GET_ACTIVE_ALERTS":
        return this.state.alerts;
    }
  }
}
