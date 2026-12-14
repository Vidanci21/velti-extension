import "../shared/polyfills";
import { apiClient } from "../shared/apiClient";
import type { RuntimeResponse } from "../shared/messages";
import { Keystore } from "../wallet/keystore";
import { ApiProxy } from "./apiProxy";
import { ConfirmationStore } from "./confirmationStore";
import {
  AUTO_LOCK_ALARM_NAME,
  POSITIONS_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  WS_WATCHDOG_ALARM_NAME,
} from "./constants";
import { GuardManager } from "./guardManager";
import { MessageRouter, supportedUrl } from "./messageRouter";
import { PositionStore } from "./positionStore";
import { SessionManager } from "./sessionManager";
import { SolanaTransferExecutor } from "./solanaTransfer";
import { BackgroundState } from "./state";
import { TradeExecutor } from "./tradeExecutor";
import type { BackgroundDependencies, RequestSender } from "./types";
import { WalletManager } from "./walletManager";
import { WsGuardClient } from "./wsGuardClient";

export {
  HARD_AUTO_LOCK_CEILING_MS,
  POSITIONS_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  WS_WATCHDOG_ALARM_NAME,
} from "./constants";
export type {
  BackgroundDependencies,
  RequestSender,
  WorkerSession,
} from "./types";

export class BackgroundService {
  private readonly session: SessionManager;
  private readonly guards: GuardManager;
  private readonly router: MessageRouter;
  constructor(deps: BackgroundDependencies) {
    const state = new BackgroundState(deps.now ?? Date.now);
    const session = new SessionManager(state, deps, {
      restorePositions: (saved, wallet) =>
        positions.restorePositions(saved, wallet),
      restoreConfirmations: (receipts) =>
        confirmations.restoreConfirmations(receipts),
      startGuards: () => positions.startGuards(),
      scheduleConfirmations: () => confirmations.scheduleConfirmations(),
    });
    this.session = session;
    const api = new ApiProxy(state, deps, session);
    const positions = new PositionStore(state, deps, session);
    const confirmations = new ConfirmationStore(state, deps, session, api);
    const transfers = new SolanaTransferExecutor(state, deps, session, api);
    const trades = new TradeExecutor(
      state,
      deps,
      session,
      api,
      positions,
      confirmations,
    );
    const guards = new GuardManager(
      state,
      deps,
      session,
      positions,
      api,
      confirmations,
      trades,
    );
    const wallet = new WalletManager(
      state,
      deps,
      session,
      positions,
      confirmations,
    );
    const router = new MessageRouter(
      state,
      deps,
      session,
      wallet,
      api,
      transfers,
      trades,
      positions,
    );
    this.guards = guards;
    this.router = router;
    state.guard = deps.guardFactory(
      (event) => {
        void guards.onGuardEvent(event).catch(() => undefined);
      },
      (refresh) => {
        if (refresh && state.keypair)
          state.tokens.delete(state.keypair.publicKey.toBase58());
        return api.authenticate();
      },
    );
  }
  public checkAutoLock(): boolean {
    return this.session.checkAutoLock();
  }
  public ensureHydrated(): Promise<void> {
    return this.session.ensureHydrated();
  }
  public async onAlarm(name: string): Promise<void> {
    await this.guards.onAlarm(name);
  }
  public async onIdleStateChanged(state: string): Promise<void> {
    await this.session.onIdleStateChanged(state);
  }
  public async onTabRemoved(tabId: number): Promise<void> {
    await this.session.onTabRemoved(tabId);
  }
  public async onTabNavigatedAway(tabId: number): Promise<void> {
    await this.session.onTabNavigatedAway(tabId);
  }
  async handle(
    value: unknown,
    sender: RequestSender,
  ): Promise<RuntimeResponse> {
    return this.router.handle(value, sender);
  }
}

export function installBackground(): BackgroundService {
  // Session secrets must never be readable by content scripts.
  const trustedStorage = Promise.resolve(
    chrome.storage.session?.setAccessLevel?.({
      accessLevel: "TRUSTED_CONTEXTS",
    }),
  );
  // Open native Chrome Side Panel on toolbar icon click (Phantom pattern)
  const configureSidePanelBehavior = () => {
    void chrome.sidePanel
      ?.setPanelBehavior?.({ openPanelOnActionClick: true })
      ?.catch(() => undefined);
    void chrome.sidePanel
      ?.setOptions?.({ path: "src/popup/index.html", enabled: true })
      ?.catch(() => undefined);
  };
  configureSidePanelBehavior();
  chrome.runtime.onInstalled?.addListener(configureSidePanelBehavior);
  chrome.runtime.onStartup?.addListener(configureSidePanelBehavior);
  chrome.action?.onClicked?.addListener((tab) => {
    if (tab.windowId !== undefined) {
      void chrome.sidePanel
        ?.open?.({ windowId: tab.windowId })
        ?.catch(() => undefined);
    }
  });
  const service = new BackgroundService({
    extensionId: chrome.runtime.id,
    popupUrl: chrome.runtime.getURL("src/popup/index.html"),
    keystore: new Keystore(),
    api: apiClient,
    rpc: {
      sendRawTransaction: async () => {
        throw new Error("Use authenticated backend relay");
      },
      confirmTransaction: async () => {
        throw new Error("Use authenticated backend confirmation");
      },
    },
    guardFactory: (onEvent, getToken) => new WsGuardClient(onEvent, getToken),
    loadSession: async () => {
      await trustedStorage;
      return (await chrome.storage.session?.get(SESSION_STORAGE_KEY))?.[
        SESSION_STORAGE_KEY
      ];
    },
    saveSession: async (session) => {
      await trustedStorage;
      if (session)
        await chrome.storage.session?.set({ [SESSION_STORAGE_KEY]: session });
      else await chrome.storage.session?.remove(SESSION_STORAGE_KEY);
    },
    loadConfirmations: async () =>
      (await chrome.storage.session?.get("axiom_guard_pending_confirmations"))
        ?.axiom_guard_pending_confirmations,
    saveConfirmations: async (receipts) => {
      await chrome.storage.session?.set({
        axiom_guard_pending_confirmations: receipts,
      });
    },
    loadSubscriptions: async () =>
      (await chrome.storage.session?.get(POSITIONS_STORAGE_KEY))?.[
        POSITIONS_STORAGE_KEY
      ],
    saveSubscriptions: async (positions) => {
      await chrome.storage.session?.set({
        [POSITIONS_STORAGE_KEY]: positions,
      });
    },
    getActiveSupportedTabId: async () => {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      return activeTab?.id !== undefined &&
        activeTab.url &&
        supportedUrl(activeTab.url)
        ? activeTab.id
        : null;
    },
    broadcastSessionState: async ({ unlocked, activeHudTabId }) => {
      const tabs = await chrome.tabs.query({});
      const contentFiles =
        chrome.runtime.getManifest?.().content_scripts?.[0]?.js ?? [];
      await Promise.allSettled(
        tabs
          .filter(
            (tab) => tab.id !== undefined && tab.url && supportedUrl(tab.url),
          )
          .map(async (tab) => {
            const tabId = tab.id!;
            const hudActive =
              unlocked && activeHudTabId !== null && tabId === activeHudTabId;
            const payload = {
              type: "SESSION_STATE_BROADCAST",
              unlocked,
              hudActive,
            };
            try {
              await chrome.tabs.sendMessage(tabId, payload);
            } catch {
              if (
                hudActive &&
                contentFiles.length > 0 &&
                chrome.scripting?.executeScript
              ) {
                await chrome.scripting.executeScript({
                  target: { tabId },
                  files: contentFiles,
                });
                for (const ms of [200, 450]) {
                  await new Promise((r) => setTimeout(r, ms));
                  try {
                    await chrome.tabs.sendMessage(tabId, payload);
                    break;
                  } catch {}
                }
              }
            }
          }),
      );
    },
    scheduleAutoLock: (delayMs) => {
      chrome.alarms?.create(AUTO_LOCK_ALARM_NAME, {
        when: Date.now() + Math.max(1_000, delayMs) + 50,
      });
    },
    clearAutoLock: () => {
      void chrome.alarms?.clear(AUTO_LOCK_ALARM_NAME);
    },
    scheduleWatchdog: () => {
      void chrome.alarms?.create(WS_WATCHDOG_ALARM_NAME, {
        periodInMinutes: 0.5,
      });
    },
    clearWatchdog: () => {
      void chrome.alarms?.clear(WS_WATCHDOG_ALARM_NAME);
    },
    broadcast: async (event, execution) => {
      const tabs = await chrome.tabs.query({});
      await Promise.allSettled(
        tabs
          .filter(
            (tab) => tab.id !== undefined && tab.url && supportedUrl(tab.url),
          )
          .map((tab) =>
            chrome.tabs.sendMessage(tab.id!, {
              type: "GUARD_EVENT_BROADCAST",
              event,
              ...(execution ? { execution } : {}),
            }),
          ),
      );
    },
    notify: async (message) => {
      await chrome.notifications.create({
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
        title: "Velti",
        message,
        priority: 2,
      });
    },
  });
  chrome.runtime.onMessage.addListener(
    (
      value: unknown,
      sender,
      sendResponse: (response: RuntimeResponse) => void,
    ) => {
      void service.handle(value, sender).then(sendResponse);
      return true;
    },
  );
  chrome.alarms?.onAlarm?.addListener((alarm) => {
    void service.onAlarm(alarm.name).catch(() => undefined);
  });
  chrome.idle?.onStateChanged?.addListener((state) => {
    void service.onIdleStateChanged(state).catch(() => undefined);
  });
  chrome.tabs?.onRemoved?.addListener((tabId) => {
    void service.onTabRemoved(tabId).catch(() => undefined);
  });
  chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
    if (
      (changeInfo.status === "loading" || changeInfo.url !== undefined) &&
      (!tab.url || !supportedUrl(tab.url))
    ) {
      void service.onTabNavigatedAway(tabId).catch(() => undefined);
    } else {
      void service
        .ensureHydrated()
        .then(() => service.checkAutoLock())
        .catch(() => undefined);
    }
  });
  return service;
}
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage)
  installBackground();
