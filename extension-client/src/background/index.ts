import "../shared/polyfills";
import { apiClient } from "../shared/apiClient";
import type { RuntimeResponse } from "../shared/messages";
import { Keystore } from "../wallet/keystore";
import { ApiProxy } from "./apiProxy";
import { ConfirmationStore } from "./confirmationStore";
import {
  AUTO_LOCK_ALARM_NAME,
  CONFIRM_RETRY_ALARM_NAME,
  POSITIONS_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  WS_WATCHDOG_ALARM_NAME,
} from "./constants";
import { GuardManager } from "./guardManager";
import { MessageRouter, supportedUrl } from "./messageRouter";
import { PaperEngine } from "./paperEngine";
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
    const paper = new PaperEngine(state, deps);
    const api = new ApiProxy(state, deps, session, paper);
    const positions = new PositionStore(state, deps, session, paper);
    const confirmations = new ConfirmationStore(state, deps, session, api);
    const transfers = new SolanaTransferExecutor(state, deps, session, api);
    const trades = new TradeExecutor(
      state,
      deps,
      session,
      api,
      positions,
      confirmations,
      paper,
    );
    const guards = new GuardManager(
      state,
      deps,
      session,
      positions,
      api,
      confirmations,
      trades,
      paper,
    );
    const wallet = new WalletManager(
      state,
      deps,
      session,
      positions,
      confirmations,
      paper,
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
      paper,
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

function installChartAxisHook(): void {
  const W = window as unknown as Record<string, unknown>;
  if (W.__agAxHook) return;
  W.__agAxHook = 1;
  const P = CanvasRenderingContext2D.prototype,
    orig = P.fillText,
    R = Math.round,
    U: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 },
    buf = new Map<HTMLCanvasElement, [DOMRect, [number, number][]]>();
  let raf = 0,
    sig = "",
    msg: unknown = 0;

  const pv = (t: string) => {
    let c = t
      .trim()
      .replace(/^[$€£+\s]+/, "")
      .replaceAll(",", "");
    if (!c || c.length > 22 || /[:/%]/.test(c)) return 0;
    const k = U[c.at(-1)?.toUpperCase() ?? ""] ?? 1;
    if (k > 1) c = c.slice(0, -1);
    const g = /^0\.0(?:([₀-₉]+)|\((\d{1,2})\))(\d+)$/.exec(c);
    if (g?.[3]) {
      const n = g[2]
        ? +g[2]
        : +[...(g[1] ?? "")].map((x) => x.charCodeAt(0) - 8320).join("");
      if (n > 0 && n <= 18) c = `0.${"0".repeat(n)}${g[3]}`;
    }
    const v = /^\d+(?:\.\d+)?$/.test(c) ? +c * k : 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  };

  const fitAx = (t: [number, number][]) => {
    if (t.length < 2) return null;
    const [y0, v0] = t[0]!,
      [y1, v1] = t.at(-1)!,
      [ym, vm] = t[t.length >> 1]!,
      dy = y1 - y0;
    if (!(dy > 10) || !(v0 > v1)) return null;
    const bl = dy / (v1 - v0),
      al = y0 - bl * v0,
      bg = dy / Math.log(v1 / v0),
      ag = y0 - bg * Math.log(v0),
      el = Math.abs(al + bl * vm - ym),
      eg = Math.abs(ag + bg * Math.log(vm) - ym),
      g = eg < el ? 1 : 0,
      a = g ? ag : al,
      b = g ? bg : bl;
    if ((g ? eg : el) > 10) return null;
    let ok = 0;
    for (const [py, pv0] of t) {
      const pred = g ? a + b * Math.log(pv0) : a + b * pv0;
      if (Math.abs(pred - py) <= 10) ok++;
    }
    return ok >= Math.max(2, Math.ceil(t.length * 0.7))
      ? ([a, b, g, Math.sqrt(v0 * v1)] as const)
      : null;
  };

  const flush = () => {
    raf = 0;
    let best: [number, number][] = [],
      br: DOMRect | null = null,
      bf: readonly [number, number, number, number] | null = null;
    for (const [r, pts] of buf.values()) {
      pts.sort((a, b) => a[0] - b[0]);
      const d = pts.filter((p, i) => !i || p[0] - pts[i - 1]![0] >= 2);
      for (let st = 0; st < 2 && st < d.length; st++) {
        const m = [d[st]!];
        for (let i = st + 1; i < d.length; i++)
          if (d[i]![1] < m.at(-1)![1]) m.push(d[i]!);
        if (
          m.length >= 2 &&
          (m.length > 2 || m.at(-1)![0] - m[0]![0] >= r.height * 0.15) &&
          m.length > best.length
        ) {
          const f0 =
            fitAx(m) ??
            (m.length >= 4
              ? (fitAx(m.slice(1)) ?? fitAx(m.slice(0, -1)))
              : null);
          if (f0) {
            best = m;
            br = r;
            bf = f0;
          }
        }
      }
    }
    buf.clear();
    if (!br || !bf) return;
    const f = [bf[0], bf[1], bf[2], R(br.top), R(br.width), bf[3]],
      ns = f.map((x) => R(x * 1e4)).join("|");
    if (ns === sig) return;
    sig = ns;
    msg = { __agAx: 1, f };
    try {
      top?.postMessage(msg, "*");
    } catch {}
  };

  P.fillText = function (t: string, x: number, y: number, w?: number) {
    try {
      const v = typeof t === "string" ? pv(t) : 0,
        c = v > 0 ? this.canvas : null;
      if (c && c.height >= 80 && c.width >= 20) {
        let b = buf.get(c);
        if (!b) {
          b = [c.getBoundingClientRect(), []];
          buf.set(c, b);
        }
        const r = b[0];
        if (r.height >= 100 && r.width >= 24) {
          const m = this.getTransform(),
            cx = (m.a * x + m.c * y + m.e) * (r.width / c.width),
            cy = (m.b * x + m.d * y + m.f) * (r.height / c.height);
          if (
            cy >= 0 &&
            cy <= r.height &&
            (r.width <= 180 || cx >= r.width - 140)
          ) {
            b[1].push([cy, v]);
            if (!raf) raf = requestAnimationFrame(flush);
          }
        }
      }
    } catch {}
    return w === undefined
      ? orig.call(this, t, x, y)
      : orig.call(this, t, x, y, w);
  };

  addEventListener("message", (e) => {
    if ((e.data as { __agAxReq?: number } | null)?.__agAxReq === 1 && msg)
      try {
        top?.postMessage(msg, "*");
      } catch {}
  });
}

const chartBridgeTabs = new Map<number, string>();

function injectChartBridge(tabId: number, url?: string): void {
  const key = url ?? "";
  if (key && chartBridgeTabs.get(tabId) === key) return;
  if (key) chartBridgeTabs.set(tabId, key);
  void chrome.scripting
    ?.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      func: installChartAxisHook,
    })
    .catch(() => {
      if (key && chartBridgeTabs.get(tabId) === key)
        chartBridgeTabs.delete(tabId);
    });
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
    loadConfirmations: async () => {
      await trustedStorage;
      return (
        await chrome.storage.session?.get("axiom_guard_pending_confirmations")
      )?.axiom_guard_pending_confirmations;
    },
    saveConfirmations: async (receipts) => {
      await trustedStorage;
      await chrome.storage.session?.set({
        axiom_guard_pending_confirmations: receipts,
      });
    },
    loadSubscriptions: async () => {
      await trustedStorage;
      return (await chrome.storage.session?.get(POSITIONS_STORAGE_KEY))?.[
        POSITIONS_STORAGE_KEY
      ];
    },
    saveSubscriptions: async (positions) => {
      await trustedStorage;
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
            if (hudActive) injectChartBridge(tabId, tab.url);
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
    scheduleConfirmationRetry: (delayMs) => {
      chrome.alarms?.create(CONFIRM_RETRY_ALARM_NAME, {
        when: Date.now() + Math.max(5_000, delayMs),
      });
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
      void service.handle(value, sender).then((res) => {
        if (
          res.ok &&
          sender.id === chrome.runtime.id &&
          sender.tab?.id !== undefined &&
          sender.url &&
          supportedUrl(sender.url) &&
          value &&
          typeof value === "object" &&
          ((value as { type?: unknown }).type === "GET_TOKEN_POSITION" ||
            (value as { type?: unknown }).type === "API_ANALYSIS")
        ) {
          injectChartBridge(sender.tab.id, sender.url);
        }
        sendResponse(res);
      });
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
    chartBridgeTabs.delete(tabId);
    void service.onTabRemoved(tabId).catch(() => undefined);
  });
  chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "loading" || changeInfo.url !== undefined) {
      chartBridgeTabs.delete(tabId);
    }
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
