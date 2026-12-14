import type {
  BuildTxResponse,
  GuardPriceTickEvent,
  TokenAnalysisResponse,
} from "../../../shared-contracts/api-types";
import type { TradingTerminalAdapter } from "../adapters/types";
import {
  DEFAULT_HUD_LAYOUT,
  DEFAULT_HUD_SETTINGS,
  HUD_LAYOUT_KEY,
  HUD_SETTINGS_KEY,
  type HudLayoutState,
  type HudTradeSettings,
  loadHudLayout,
  loadHudSettings,
  priorityFeeToLamports,
  sanitizeHudLayout,
  sanitizeHudSettings,
  saveHudLayout,
  saveHudSettings,
  slippagePctToBps,
} from "../shared/hudConfig";
import {
  type GuardExecution,
  type HudTokenPosition,
  isHudGuardEventBroadcast,
  type SignedTxResult,
  sendHudMessage as send,
  type WalletStatusData,
} from "../shared/hudProtocol";
import type { WalletPreferences } from "../shared/popupProtocol";
import { maintainHudHost } from "./hostLifecycle";
import { createHudView, type ExitAlertEvent, type HudModel } from "./hudView";

export interface HudRuntimeOptions {
  readonly adapter: TradingTerminalAdapter;
  readonly initialMint: string | null;
  readonly onRequestClose?: () => void;
  readonly onOpen?: () => void;
  readonly debounceMs?: number;
}
export interface HudRuntimeController {
  setMint(mint: string | null): void;
  setVisible(visible: boolean): void;
  getShadowRoot(): ShadowRoot;
  destroy(): void;
}

const EMPTY = {
  an: null,
  ld: false,
  tk: null,
  ex: null,
  to: null,
  ep: null,
  bs: 0,
  pos: null,
} as const;
const isN = (x: unknown): x is number => typeof x === "number";

export function createHudRuntime(
  opts: HudRuntimeOptions,
): HudRuntimeController {
  const { adapter: ad } = opts,
    debMs = opts.debounceMs ?? 600,
    dc = document,
    HID = "velti-shadow-host",
    tok = `${Math.random()}`,
    de = dc.documentElement;
  de.dataset.vh = tok;
  for (const el of dc.querySelectorAll(`#${HID}`)) el.remove();
  const host = dc.createElement("div");
  host.id = HID;
  const sr = host.attachShadow({ mode: "closed" });
  let stopHost = () => {};

  let s: HudModel = {
      ...EMPTY,
      pl: ad.id,
      lb: ad.label,
      m: opts.initialMint,
      col: false,
      vis: true,
      ws: {
        exists: false,
        unlocked: false,
        publicKey: null,
        wsConnected: false,
      },
      by: null,
      cfg: DEFAULT_HUD_SETTINGS,
      lay: DEFAULT_HUD_LAYOUT,
    },
    prefs: WalletPreferences | null = null,
    lastRst = 0,
    seq = 0,
    dead = false,
    debT: ReturnType<typeof setTimeout> | undefined;

  const renderAll = () => {
      if (!dead) view.render(s);
    },
    set = (p: Partial<HudModel>) => {
      s = { ...s, ...p };
      renderAll();
    },
    fail = (t: string, e: unknown) =>
      !dead &&
      set({
        to: {
          k: "e",
          t,
          d: typeof e === "string" ? e : e instanceof Error ? e.message : "Err",
        },
      }),
    visOk = () => !dead && !dc.hidden && !s.col && s.vis,
    q = <T>(m: Parameters<typeof send>[0]) => send<T>(m).catch(() => undefined),
    refreshW = async () => {
      const ws = await q<WalletStatusData>({ type: "GET_WALLET_STATUS" });
      if (dead || !ws) return;
      s.ws = ws;
      if (ws.publicKey && ws.unlocked) {
        const m = s.m;
        if (m)
          void q<HudTokenPosition | undefined>({
            type: "GET_TOKEN_POSITION",
            mint: m,
          }).then(
            (p) =>
              !dead &&
              s.m === m &&
              p &&
              [p.sol, p.token, p.tokenUsd].every(isN) &&
              set({ pos: p }),
          );
        renderAll();
      } else set({ pos: null });
    },
    refreshAux = () => {
      if (!visOk()) return;
      void refreshW();
      void q<WalletPreferences>({ type: "GET_PREFERENCES" }).then((p) => {
        if (!dead && p) prefs = p;
      });
    },
    loadAn = async (mint: string, force?: boolean, silent?: boolean) => {
      const id = ++seq;
      if (!silent) set({ ld: true });
      try {
        const an = await send<TokenAnalysisResponse>({
          type: "API_ANALYSIS",
          mint,
          ...(force ? { refresh: true } : {}),
        });
        if (dead || id !== seq || s.m !== mint) return;
        set({ an, ld: false });
      } catch {
        if (!dead && id === seq && s.m === mint) set({ ld: false });
      }
    },
    sched = (mint: string | null) => {
      clearTimeout(debT);
      if (!mint) return;
      if (debMs <= 0) return void loadAn(mint);
      set({ ld: true });
      debT = setTimeout(
        () => !dead && s.m === mint && void loadAn(mint),
        debMs,
      );
    },
    subG = (m: string, w: string, px: number) =>
      q({
        type: "SUBSCRIBE_GUARD",
        subscription: {
          type: "SUBSCRIBE_POSITION",
          wallet: w,
          mint: m,
          platform: ad.id,
          entryPriceUsd: px,
          antiRugEnabled: true,
          trailingStopEnabled: false,
          trailingStopPct: 15,
          slippageBps: slippagePctToBps(s.cfg.slippagePct),
        },
      }),
    syncG = (on: boolean) => {
      const m = s.m,
        w = s.ws.publicKey;
      if (m && w && s.ws.unlocked && ((s.pos?.token ?? 0) > 0 || s.bs > 0))
        void send({
          type: "UPDATE_GUARD_LEVELS",
          subscription: {
            type: "UPDATE_POSITION_LEVELS",
            wallet: w,
            mint: m,
            antiRugEnabled: on,
          },
        }).catch(() => {
          const px = s.ep ?? s.tk?.priceUsd ?? s.an?.priceUsd ?? 0;
          if (on && px > 0) void subG(m, w, px);
        });
    },
    trade = async (side: "buy" | "sell", val: number) => {
      const { m, ws, pos, cfg } = s,
        w = ws.publicKey,
        isB = side === "buy";
      if (!m || !ws.exists || !w || !ws.unlocked || !prefs)
        return fail(
          "Not Ready",
          !m ? "Open token" : !ws.unlocked ? "Unlock vault" : "Loading",
        );
      if (!isB && pos && pos.token <= 0 && s.bs <= 0 && s.ep === null)
        return fail("No Position", "0 tokens");
      if (isB && pos && pos.sol < val)
        return fail("Insufficient SOL", `${pos.sol.toFixed(3)} SOL`);
      set({ by: `${side}-${val}` });
      try {
        const b = await send<BuildTxResponse>({
          type: "API_BUILD_TX",
          body: {
            wallet: w,
            mint: m,
            side,
            platform: ad.id,
            ...(isB ? { amountSol: val } : { sellPct: val }),
            slippageBps: slippagePctToBps(cfg.slippagePct),
            priorityFeeLamports: priorityFeeToLamports(cfg.priorityFee),
            jitoTipLamports: cfg.mevProtect
              ? Math.max(prefs.jitoTipLamports, 100_000)
              : 0,
            referralCode: prefs.referralCode,
          },
        });
        if (dead || s.m !== m) return;
        const fb = b.feeBreakdown,
          sg = await send<SignedTxResult>({
            type: "SIGN_AND_SEND_TX",
            requestId: b.requestId,
            mint: b.mint,
            side: b.side,
            platform: b.platform,
            grossVolumeUsd: fb.grossVolumeUsd,
            appliedTierBps: fb.appliedTierBps,
            feeUsd: fb.protocolFeeUsd,
            unsignedTxBase64: b.unsignedTxBase64,
            mode: b.mode,
          });
        if (dead || s.m !== m) return;
        const fill = s.tk?.priceUsd ?? s.an?.priceUsd ?? 0,
          bs = isB ? s.bs + val : val === 100 ? 0 : s.bs * (1 - val / 100),
          ep = isB
            ? fill > 0
              ? s.ep && s.bs > 0
                ? (s.ep * s.bs + fill * val) / bs
                : fill
              : s.ep
            : val === 100
              ? null
              : s.ep,
          ok = !sg.confirmationPending;
        if (isB && cfg.antiRugEnabled && fill > 0) void subG(m, w, fill);
        set({
          bs,
          ep,
          to: {
            k: ok ? "s" : "i",
            t: `${ok ? (isB ? `Bought ${val} SOL` : `Sold ${val}%`) : "Pending"} (${sg.mode.toUpperCase()})`,
            d: `${fb.appliedTierBps} bps · Saved $${fb.savedVsPlatformUsd.toFixed(2)} · ${sg.signature.slice(0, 6)}`,
          },
        });
        void refreshW();
      } catch (e) {
        fail("Trade", e);
      } finally {
        dead || set({ by: null });
      }
    },
    setCol = (col: boolean) => {
      s.lay = { ...s.lay, minimized: col };
      void saveHudLayout(s.lay);
      set({ col });
      col || refreshAux();
    },
    cr = typeof chrome < "u" ? chrome.runtime : undefined,
    cpT = (t: string | null) =>
      t && navigator.clipboard?.writeText(t).catch(() => {}),
    view = createHudView(sr, {
      col: setCol,
      cls() {
        set({ vis: false });
        void q({ type: "CLOSE_HUD" });
        opts.onRequestClose?.();
      },
      cp: () => cpT(s.m),
      cpW: () => cpT(s.ws.publicKey),
      trd: (side, v) => void trade(side, v),
      ar: () => {
        const next = !s.cfg.antiRugEnabled;
        s.cfg = { ...s.cfg, antiRugEnabled: next };
        void saveHudSettings(s.cfg);
        renderAll();
        void syncG(next);
      },
      saveCfg: (cfg: HudTradeSettings) => {
        s.cfg = cfg;
        void saveHudSettings(cfg);
        renderAll();
      },
      saveLay: (lay: HudLayoutState) => {
        s.lay = lay;
        s.col = lay.minimized;
        void saveHudLayout(lay);
      },
      dto: () => set({ to: null }),
    }),
    onKey = (e: Event) => {
      const k = e as KeyboardEvent;
      if (k.altKey && k.key.toLowerCase() === "g") {
        k.preventDefault();
        if (!s.vis) {
          opts.onOpen?.();
          s.vis = true;
          setCol(false);
        } else setCol(!s.col);
      }
    },
    onVis = () => {
      if (visOk()) {
        refreshAux();
        s.m && void loadAn(s.m, false, true);
      }
    },
    rEv = (on: boolean) => {
      const a = on ? "addEventListener" : "removeEventListener",
        l = on ? "addListener" : "removeListener";
      window[a]("keydown", onKey);
      dc[a]("visibilitychange", onVis);
      rt?.[l](onMsg);
      stEv?.[l](onSt);
    },
    onMsg = (msg: unknown, sender: chrome.runtime.MessageSender) => {
      if (
        !cr ||
        sender.id !== cr.id ||
        sender.tab ||
        !isHudGuardEventBroadcast(msg)
      )
        return;
      const xe = msg.execution as GuardExecution | undefined;
      if (
        xe &&
        !(
          /^(signed|failed|locked)$/.test(xe.status) &&
          /^(mock|live)$/.test(xe.mode)
        )
      )
        return;
      const ev = msg.event,
        t = ev.type,
        m = s.m;
      if (
        t === "PRICE_TICK" &&
        m &&
        ev.mint === m &&
        [ev.priceUsd, ev.pnlPct, ev.devHoldingPct].every(isN)
      )
        set({ tk: ev as GuardPriceTickEvent });
      else if (
        (t === "EXECUTE_AUTO_EXIT" || t === "FIRE_ARMED_EXIT") &&
        m &&
        ev.mint === m &&
        typeof ev.reason === "string" &&
        isN(ev.currentPriceUsd)
      ) {
        const ok = xe?.status === "signed";
        set({
          col: false,
          ex: ev as ExitAlertEvent,
          xe,
          to: {
            k: ok ? "s" : "e",
            t: `Auto-Exit ${ok ? `Signed (${ev.reason})` : xe?.status === "locked" ? "Locked" : "Failed"}`,
            d: ok
              ? `Signed ${t === "FIRE_ARMED_EXIT" ? 100 : ev.sellPct}% @ $${ev.currentPriceUsd}`
              : (xe?.error ?? "Not signed"),
          },
        });
      } else if (t === "GUARD_WARNING" && (!ev.mint || ev.mint === m))
        set({ to: { k: "e", t: `Guard (${ev.code})`, d: ev.message } });
    },
    onSt = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (dead || area !== "local") return;
      if (HUD_SETTINGS_KEY in changes)
        set({ cfg: sanitizeHudSettings(changes[HUD_SETTINGS_KEY]?.newValue) });
      if (HUD_LAYOUT_KEY in changes) {
        const nL = sanitizeHudLayout(changes[HUD_LAYOUT_KEY]?.newValue),
          rst = nL.resetNonce !== undefined && nL.resetNonce !== lastRst;
        if (rst) {
          lastRst = nL.resetNonce!;
          opts.onOpen?.();
        }
        const lay = rst ? { ...nL, minimized: false } : nL;
        view.applyLayout?.(lay);
        set({ ...(rst ? { vis: true } : {}), col: lay.minimized, lay });
        if (rst) refreshAux();
      }
    };

  const rt = cr?.onMessage,
    stEv = typeof chrome < "u" ? chrome.storage?.onChanged : undefined;
  void Promise.all([loadHudSettings(), loadHudLayout()]).then(([cfg, lay]) => {
    if (dead) return;
    lastRst = lay.resetNonce ?? 0;
    view.applyLayout?.(lay);
    set({ cfg, lay, col: lay.minimized });
    if (!lay.minimized) refreshAux();
  });

  const auxT = setInterval(refreshAux, 8e3),
    scanT = setInterval(
      () => visOk() && s.m && void loadAn(s.m, false, true),
      15e3,
    );
  rEv(true);
  renderAll();
  refreshAux();
  if (s.m) sched(s.m);

  const ctrl: HudRuntimeController = {
    setMint(next) {
      if (!dead && next !== s.m) {
        seq++;
        clearTimeout(debT);
        set({
          ...EMPTY,
          m: next,
        });
        if (next) {
          sched(next);
          void refreshW();
        }
      }
    },
    setVisible(vis) {
      if (!dead) {
        set({ vis });
        vis && refreshAux();
      }
    },
    getShadowRoot: () => sr,
    destroy() {
      if (dead) return;
      dead = true;
      seq++;
      clearTimeout(debT);
      clearInterval(auxT);
      clearInterval(scanT);
      rEv(false);
      view.destroy();
      stopHost();
      host.remove();
      if (de.dataset.vh === tok) delete de.dataset.vh;
    },
  };
  stopHost = maintainHudHost(host, tok, () => ctrl.destroy());
  return ctrl;
}
