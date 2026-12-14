import { resolveAdapter } from "../adapters";
import type { TradingTerminalAdapter } from "../adapters/types";
import {
  isHudSessionStateBroadcast,
  sendHudMessage,
  type WalletStatusData,
} from "../shared/hudProtocol";
import type { HudRuntimeController } from "./hudRuntime";
import {
  type ObservedTarget,
  observeTargetNavigation,
  resolveObservedTarget,
} from "./spaObserver";

export interface ContentBootstrapOptions {
  readonly adapter: TradingTerminalAdapter;
  readonly loadRuntime?: () => Promise<typeof import("./hudRuntime")>;
  readonly debounceMs?: number;
}
export interface ContentBootstrapController {
  isRuntimeLoaded(): boolean;
  destroy(): void;
}

export function createContentBootstrap(
  opts: ContentBootstrapOptions,
): ContentBootstrapController {
  const { adapter } = opts,
    load = opts.loadRuntime ?? (() => import("./hudRuntime"));
  let target: ObservedTarget | null = resolveObservedTarget(
      adapter,
      new URL(location.href),
      document,
    ),
    active = false,
    dismissed = false,
    dead = false,
    rt: HudRuntimeController | null = null,
    loading: Promise<HudRuntimeController | null> | null = null;

  const show = () => !dismissed && (Boolean(target?.address) || active);
  const sync = async () => {
    if (dead) return;
    if (!show()) return rt?.setVisible(false);
    if (!rt) {
      loading ??= load()
        .then((m) => {
          if (dead) return null;
          rt = m.createHudRuntime({
            adapter,
            initialMint: target?.address ?? null,
            debounceMs: opts.debounceMs,
            onRequestClose() {
              dismissed = true;
              active = false;
              rt?.setVisible(false);
            },
            onOpen() {
              dismissed = false;
            },
          });
          return rt;
        })
        .finally(() => {
          loading = null;
        });
      await loading;
      if (dead || !rt) return;
    }
    rt.setMint(target?.address ?? null);
    rt.setVisible(show());
  };

  const syncSw = () => {
    void sendHudMessage<WalletStatusData>({ type: "GET_WALLET_STATUS" })
      .then((st) => {
        if (dead) return;
        const on = Boolean(st.unlocked && st.hudActive);
        if (on) dismissed = false;
        active = on;
        void sync();
      })
      .catch(() => undefined);
  };

  const stopNav = observeTargetNavigation(adapter, (next) => {
    if (next?.address && next.address !== target?.address) dismissed = false;
    target = next;
    void sync();
  });

  const cr = typeof chrome < "u" ? chrome.runtime : undefined,
    onMsg = (msg: unknown, sender: chrome.runtime.MessageSender) => {
      if (
        !cr ||
        sender.id !== cr.id ||
        sender.tab ||
        !isHudSessionStateBroadcast(msg)
      )
        return;
      const on = Boolean(msg.unlocked && msg.hudActive);
      if (on) dismissed = false;
      else if (active) dismissed = true;
      active = on;
      void sync();
    };
  const dc = document,
    onVis = () => !dc.hidden && syncSw(),
    rm = cr?.onMessage;
  rm?.addListener(onMsg);
  dc.addEventListener("visibilitychange", onVis);
  void sync();
  syncSw();

  return {
    isRuntimeLoaded: () => rt !== null,
    destroy() {
      if (dead) return;
      dead = true;
      stopNav();
      dc.removeEventListener("visibilitychange", onVis);
      rm?.removeListener(onMsg);
      rt?.destroy();
      rt = null;
    },
  };
}

if (typeof document < "u") {
  const ad = resolveAdapter(location.href),
    g = globalThis as { __vh?: ContentBootstrapController };
  if (ad) {
    g.__vh?.destroy();
    g.__vh = createContentBootstrap({ adapter: ad });
  }
}
