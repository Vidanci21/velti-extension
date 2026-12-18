import { resolveAdapter } from "../adapters";
import type { TradingTerminalAdapter } from "../adapters/types";
import {
  isHudSessionStateBroadcast,
  sendHudMessage,
  type WalletStatusData,
} from "../shared/hudProtocol";
import type { HudRuntimeController } from "./hudRuntime";
import { type ObservedTarget, observeTargetNavigation } from "./spaObserver";

export interface ContentBootstrapOptions {
  readonly adapter: TradingTerminalAdapter;
  readonly loadRuntime?: () => Promise<typeof import("./hudRuntime")>;
  readonly debounceMs?: number;
}
export interface ContentBootstrapController {
  isRuntimeLoaded(): boolean;
  destroy(): void;
}

const DK = "velti_hud_dismissed_v1",
  UK = "velti_ui_settings_v1";

export function createContentBootstrap(
  opts: ContentBootstrapOptions,
): ContentBootstrapController {
  const { adapter } = opts,
    load = opts.loadRuntime ?? (() => import("./hudRuntime"));
  let target: ObservedTarget | null = null,
    active = false,
    dismissed = false,
    enabled = true,
    dead = false,
    rt: HudRuntimeController | null = null,
    loading: Promise<HudRuntimeController | null> | null = null;

  const ch = typeof chrome < "u" ? chrome : undefined,
    sl = ch?.storage?.local,
    cr = ch?.runtime,
    setD = (v: boolean) => {
      dismissed = v;
      void sl?.set({ [DK]: v }).catch(() => {});
    },
    rdEn = (v: unknown) =>
      (v as { enabledTerminals?: Record<string, unknown> } | undefined)
        ?.enabledTerminals?.[adapter.id] !== false,
    initD = sl
      ?.get([DK, UK])
      .then((r) => {
        if (!dead && r) {
          if (!active && r[DK]) dismissed = true;
          enabled = rdEn(r[UK]);
        }
      })
      .catch(() => {}),
    show = () => enabled && !dismissed && (Boolean(target?.address) || active),
    sync = async () => {
      await initD;
      if (dead) return;
      if (!show()) return rt?.setVisible(false);
      if (!rt) {
        if (!loading) {
          loading = load()
            .then((m) => {
              if (dead) return null;
              rt = m.createHudRuntime({
                adapter,
                initialMint: target?.address ?? null,
                debounceMs: opts.debounceMs,
                onRequestClose() {
                  setD(true);
                  active = false;
                  rt?.setVisible(false);
                },
                onOpen: () => setD(false),
              });
              return rt;
            })
            .finally(() => {
              loading = null;
            });
        }
        await loading;
        if (dead || !rt) return;
      }
      rt.setMint(target?.address ?? null);
      rt.setVisible(show());
    },
    setOn = (on: boolean, disOff?: boolean) => {
      if (on) setD(false);
      else if (disOff && active) dismissed = true;
      active = on;
      void sync();
    },
    syncSw = () =>
      void sendHudMessage<WalletStatusData>({ type: "GET_WALLET_STATUS" })
        .then((st) => !dead && setOn(!!(st.unlocked && st.hudActive)))
        .catch(() => {});

  const stopNav = observeTargetNavigation(adapter, (next) => {
    target = next;
    void sync();
  });

  const onMsg = (msg: unknown, sender: chrome.runtime.MessageSender) => {
    if (
      cr &&
      sender.id === cr.id &&
      !sender.tab &&
      isHudSessionStateBroadcast(msg)
    )
      setOn(!!(msg.unlocked && msg.hudActive), true);
  };
  const onSt = (c: Record<string, chrome.storage.StorageChange>, a: string) => {
    if (!dead && a === "local" && UK in c) {
      enabled = rdEn(c[UK]?.newValue);
      void sync();
    }
  };
  const dc = document,
    onVis = () => !dc.hidden && syncSw(),
    rEv = (on: boolean) => {
      const l = on ? "addListener" : "removeListener";
      dc[on ? "addEventListener" : "removeEventListener"](
        "visibilitychange",
        onVis,
      );
      cr?.onMessage?.[l](onMsg);
      ch?.storage?.onChanged?.[l](onSt);
    };
  rEv(true);
  syncSw();

  return {
    isRuntimeLoaded: () => rt !== null,
    destroy() {
      if (dead) return;
      dead = true;
      stopNav();
      rEv(false);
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
