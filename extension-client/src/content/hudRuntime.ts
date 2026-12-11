import type {
  BuildTxResponse,
  GuardPriceTickEvent,
  SimulateRugResponse,
  TokenAnalysisResponse,
  UserStatsResponse,
} from "../../../shared-contracts/api-types";
import type { TradingTerminalAdapter } from "../adapters/types";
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
import {
  createHudView,
  type ExitAlertEvent,
  type HudModel,
  ls,
} from "./hudView";
import { createTacticalRail, type TacticalLevelPatch } from "./tacticalRail";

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
  ae: null,
  re: null,
  tk: null,
  ex: null,
  xe: undefined,
  to: null,
  ar: false,
  tr: false,
  slU: null,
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
    HID = "axiom-guard-shadow-host";
  dc.getElementById(HID)?.remove();
  const host = dc.createElement("div");
  host.id = HID;
  const sr = host.attachShadow({ mode: "closed" }),
    stopHost = maintainHudHost(host);

  const saveCol = () => ls("ag_c", s.col ? "1" : "0");
  let s: HudModel = {
    ...EMPTY,
    pl: ad.id,
    lb: ad.label,
    m: opts.initialMint,
    col: ls("ag_c") === "1",
    vis: true,
    hr: false,
    ws: { exists: false, unlocked: false, publicKey: null, wsConnected: false },
    st: null,
    sl: 15,
    tp: 50,
    by: null,
    md: null,
  };
  let prefs: WalletPreferences | null = null,
    guardMint: string | null = null,
    seq = 0,
    dead = false,
    debT: ReturnType<typeof setTimeout> | undefined,
    subQ: Promise<void> = Promise.resolve();
  const subCfg = new Map<string, string>();

  const patchLv = (p: TacticalLevelPatch, clr = false) => {
      if (p.takeProfitPct !== undefined) s.tp = p.takeProfitPct;
      if (p.trailingStopPct !== undefined) {
        s.sl = p.trailingStopPct;
        if (clr && p.stopLossPriceUsd === undefined) s.slU = null;
      }
      if (p.stopLossPriceUsd !== undefined) s.slU = p.stopLossPriceUsd;
    },
    rail = createTacticalRail(sr, ad, {
      prev: (p) => {
        patchLv(p);
        if (!dead) view.render(s);
      },
      comm: (p) => void applyLv(p),
      bnd: () => {
        if (!dead) {
          s.hr = rail.hasChartBounds();
          view.render(s);
        }
      },
    });
  const renderAll = () => {
    if (dead) return;
    s.hr = rail.hasChartBounds();
    view.render(s);
    const ap = s.an?.priceUsd,
      tkp = s.tk?.priceUsd,
      ep = s.ep ?? ap ?? tkp ?? 0;
    rail.update({
      v: s.vis && (!s.col || s.ar || s.tr) && Boolean(s.m) && ep > 0,
      m: s.m,
      ep,
      cp: tkp ?? ap ?? ep,
      mc: s.tk?.marketCapUsd ?? s.an?.marketCapUsd ?? 0,
      tp: s.tp,
      sl: s.sl,
      slU: s.slU,
      live: s.bs > 0 || s.ep !== null || (s.pos !== null && s.pos.token > 0),
    });
  };
  const set = (p: Partial<HudModel>) => {
    s = { ...s, ...p };
    renderAll();
  };
  const fail = (t: string, e: unknown, fb = "Failed") =>
    !dead &&
    set({
      to: {
        k: "e",
        t,
        d: typeof e === "string" ? e : e instanceof Error ? e.message : fb,
      },
    });

  const visOk = () => !dead && !dc.hidden && !s.col && s.vis,
    q = <T>(m: Parameters<typeof send>[0]) => send<T>(m).catch(() => undefined),
    refreshW = async () => {
      const ws = await q<WalletStatusData>({ type: "GET_WALLET_STATUS" });
      if (dead || !ws) return;
      s.ws = ws;
      if (!ws.publicKey || !ws.unlocked) return set({ st: null, pos: null });
      syncSub();
      const mint = s.m;
      if (mint)
        void q<HudTokenPosition | undefined>({
          type: "GET_TOKEN_POSITION",
          mint,
        }).then(
          (p) =>
            !dead &&
            s.m === mint &&
            p &&
            [p.sol, p.token, p.tokenUsd].every(isN) &&
            set({ pos: p }),
        );
      void send<UserStatsResponse>({ type: "API_STATS", wallet: ws.publicKey })
        .then((st) => !dead && set({ st }))
        .catch(() => !dead && renderAll());
    },
    refreshAux = () => {
      if (!visOk()) return;
      void refreshW();
      void q<WalletPreferences>({ type: "GET_PREFERENCES" }).then((p) => {
        if (!dead && p) {
          prefs = p;
          syncSub();
        }
      });
    };

  const syncSub = () => {
    const { m, ws, an, ae, ld, ar, tr, sl, tp, slU } = s,
      w = ws.publicKey;
    if (
      !m ||
      guardMint !== m ||
      !w ||
      !ws.unlocked ||
      !prefs ||
      (an?.mint !== m && (ld || !ae))
    )
      return;
    const slip = prefs.slippageBps,
      okAn = an?.mint === m,
      ep =
        s.ep && s.ep > 0 ? s.ep : okAn && an.priceUsd > 0 ? an.priceUsd : 5e-4,
      ww = okAn ? an.watchWallets : [];
    subQ = subQ
      .catch(() => undefined)
      .then(async () => {
        const k = `${w}:${m}`,
          wm = { wallet: w, mint: m };
        if (!ar && !tr) {
          if (subCfg.delete(k))
            await send({
              type: "UNSUBSCRIBE_GUARD",
              subscription: { type: "UNSUBSCRIBE_POSITION", ...wm },
            });
          return;
        }
        const c = JSON.stringify([
          k,
          ar,
          tr,
          sl,
          tr ? tp : null,
          tr ? slU : null,
          slip,
          [...ww].sort(),
        ]);
        if (subCfg.get(k) === c) return;
        await send({
          type: "SUBSCRIBE_GUARD",
          subscription: {
            type: "SUBSCRIBE_POSITION",
            ...wm,
            platform: ad.id,
            entryPriceUsd: ep,
            antiRugEnabled: ar,
            trailingStopEnabled: tr,
            trailingStopPct: sl,
            ...(tr ? { takeProfitPct: tp } : {}),
            ...(tr && slU ? { stopLossPriceUsd: slU } : {}),
            watchWallets: ww,
            slippageBps: slip,
          },
        });
        subCfg.set(k, c);
      });
    void subQ.catch((e) => fail("Sub", e));
  };

  const loadAn = async (mint: string, force?: boolean, silent?: boolean) => {
    const id = ++seq;
    if (!silent) set({ ld: true, ae: null, re: null });
    try {
      const an = await send<TokenAnalysisResponse>({
        type: "API_ANALYSIS",
        mint,
        ...(force ? { refresh: true } : {}),
      });
      if (dead || id !== seq || s.m !== mint) return;
      set({ an, md: an.mode, ld: false, ae: null, re: null });
      syncSub();
    } catch (e) {
      if (dead || id !== seq || s.m !== mint) return;
      const msg = e instanceof Error ? e.message : "Scan failed";
      set(
        s.an?.mint === mint && (silent || force)
          ? { ld: false, re: msg }
          : { ld: false, ae: msg },
      );
    }
  };
  const sched = (mint: string | null) => {
    clearTimeout(debT);
    if (!mint) return;
    if (debMs <= 0) return void loadAn(mint);
    set({ ld: true });
    debT = setTimeout(() => !dead && s.m === mint && void loadAn(mint), debMs);
  };
  const applyLv = async (p: TacticalLevelPatch) => {
    patchLv(p, true);
    renderAll();
    const { m, ws } = s;
    if (!(s.ar || s.tr) || !m || !ws.unlocked || !ws.publicKey) return;
    try {
      await send({
        type: "UPDATE_GUARD_LEVELS",
        subscription: {
          type: "UPDATE_POSITION_LEVELS",
          wallet: ws.publicKey,
          mint: m,
          ...p,
        },
      });
    } catch (e) {
      fail("Level", e);
    }
  };

  const trade = async (side: "buy" | "sell", val: number) => {
    const { m, ws, pos } = s,
      w = ws.publicKey;
    if (!m || !ws.exists || !w || !ws.unlocked || !prefs)
      return fail(
        "Not Ready",
        !m ? "Open token" : !ws.unlocked ? "Unlock vault" : "Loading",
      );
    if (side === "sell" && pos && pos.token <= 0 && s.bs <= 0 && s.ep === null)
      return fail("No Position", "0 tokens");
    if (side === "buy" && pos && pos.sol < val)
      return fail("Insufficient SOL", `${pos.sol.toFixed(3)} SOL`);
    set({ by: `${side}-${val}` });
    try {
      const isB = side === "buy",
        b = await send<BuildTxResponse>({
          type: "API_BUILD_TX",
          body: {
            wallet: w,
            mint: m,
            side,
            platform: ad.id,
            ...(isB ? { amountSol: val } : { sellPct: val }),
            slippageBps: prefs.slippageBps,
            priorityFeeLamports: prefs.priorityFeeLamports,
            jitoTipLamports: prefs.jitoTipLamports,
            referralCode: prefs.referralCode,
          },
        });
      if (dead || s.m !== m) return;
      const {
          feeBreakdown: fb,
          requestId,
          mint,
          side: sd,
          platform,
          unsignedTxBase64,
          mode,
        } = b,
        sg = await send<SignedTxResult>({
          type: "SIGN_AND_SEND_TX",
          requestId,
          mint,
          side: sd,
          platform,
          grossVolumeUsd: fb.grossVolumeUsd,
          appliedTierBps: fb.appliedTierBps,
          feeUsd: fb.protocolFeeUsd,
          unsignedTxBase64,
          mode,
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
      set({
        bs,
        ep,
        to: {
          k: ok ? "s" : "i",
          t: `${ok ? (isB ? `Bought ${val} SOL` : `Sold ${val}%`) : "Pending"} (${sg.mode.toUpperCase()})`,
          d: `${fb.appliedTierBps} bps • Saved $${fb.savedVsPlatformUsd.toFixed(2)} • ${sg.signature.slice(0, 6)}`,
        },
      });
      void refreshW();
    } catch (e) {
      fail("Trade", e);
    } finally {
      if (!dead) set({ by: null });
    }
  };

  const tog = (k: "ar" | "tr") => () => {
    guardMint = s.m;
    set({ [k]: !s[k] });
    syncSub();
  };
  const setCol = (col: boolean) => {
      s.col = col;
      saveCol();
      renderAll();
      if (!col) refreshAux();
    },
    view = createHudView(sr, {
      col: setCol,
      cls() {
        set({ vis: false });
        void q({ type: "CLOSE_HUD" });
        opts.onRequestClose?.();
      },
      cp: () =>
        s.m && void navigator.clipboard?.writeText(s.m).catch(() => undefined),
      rf: () =>
        cr && !cr.id ? location.reload() : s.m && void loadAn(s.m, true),
      trd: (side, v) => void trade(side, v),
      ar: tog("ar"),
      tr: tog("tr"),
      lv: (p) => void applyLv(p),
      sim() {
        const { m, ws } = s;
        if (
          !m ||
          !ws.publicKey ||
          !ws.unlocked ||
          s.md !== "mock" ||
          !(s.ar || s.tr)
        )
          return;
        set({ by: "sim" });
        void send<SimulateRugResponse>({
          type: "API_SIMULATE_RUG",
          body: {
            mint: m,
            wallet: ws.publicKey,
            dumpPct: 32,
            triggerReason: "SIMULATED_RUG",
          },
        })
          .then(
            (r) =>
              !dead &&
              set({
                to: {
                  k: r.triggered ? "i" : "e",
                  t: r.triggered ? "Rug Dispatched" : "No Guard",
                  d: r.triggered
                    ? `${r.triggerReason} (${r.dumpPct}%)`
                    : "Enable Guard",
                },
              }),
          )
          .catch((e) => fail("Sim Failed", e))
          .finally(() => !dead && set({ by: null }));
      },
      dto: () => set({ to: null }),
    });

  const onKey = (e: Event) => {
    const k = e as KeyboardEvent;
    if (k.altKey && k.key.toLowerCase() === "g") {
      k.preventDefault();
      if (!s.vis) {
        opts.onOpen?.();
        s.vis = true;
        setCol(false);
      } else setCol(!s.col);
    }
  };
  const onVis = () => {
    if (visOk()) {
      refreshAux();
      if (s.m) void loadAn(s.m, false, true);
    }
  };
  const rEv = (on: boolean) => {
    const a = on ? "addEventListener" : "removeEventListener";
    window[a]("keydown", onKey);
    dc[a]("visibilitychange", onVis);
  };
  const cr = typeof chrome !== "undefined" ? chrome.runtime : undefined,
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
      } else if (t === "LEVELS_UPDATED" && m && ev.mint === m)
        set({
          sl: ev.trailingStopPct,
          tp: ev.takeProfitPct ?? s.tp,
          slU: ev.stopLossPriceUsd ?? null,
        });
      else if (t === "GUARD_WARNING" && (!ev.mint || ev.mint === m))
        set({ to: { k: "e", t: `Guard (${ev.code})`, d: ev.message } });
    };
  const rt = cr?.onMessage;
  rt?.addListener(onMsg);
  const auxT = setInterval(refreshAux, 8e3),
    scanT = setInterval(
      () => visOk() && s.m && void loadAn(s.m, false, true),
      15e3,
    );
  rEv(true);
  renderAll();
  refreshAux();
  if (s.m) sched(s.m);

  return {
    setMint(next) {
      if (!dead && next !== s.m) {
        seq++;
        guardMint = null;
        clearTimeout(debT);
        set({ ...EMPTY, m: next });
        if (next) {
          sched(next);
          void refreshW();
        }
      }
    },
    setVisible(vis) {
      if (!dead) {
        set({ vis });
        if (vis) refreshAux();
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
      rt?.removeListener(onMsg);
      rail.destroy();
      view.destroy();
      stopHost();
      host.remove();
    },
  };
}
