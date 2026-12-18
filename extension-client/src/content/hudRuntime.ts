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
  PAPER_STORAGE_KEY,
  type PaperStateSnapshot,
  type PaperTradeResult,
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
    lpx: undefined,
  } as const,
  isN = (x: unknown): x is number => typeof x === "number";

export function createHudRuntime(
  opts: HudRuntimeOptions,
): HudRuntimeController {
  const { adapter: ad } = opts,
    debMs = opts.debounceMs ?? 600,
    dc = document,
    HID = "velti-shadow-host",
    tok = `${Math.random()}`,
    gt = globalThis as { __vhTok?: string };
  gt.__vhTok = tok;
  for (const el of dc.querySelectorAll(`#${HID}`)) el.remove();
  const host = dc.createElement("div");
  host.id = HID;
  const sr = host.attachShadow({ mode: "closed" });
  let stopHost = () => {};

  let s: HudModel = {
      ...EMPTY,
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
      pp: null,
    },
    prefs: WalletPreferences | null = null,
    lastRst = 0,
    seq = 0,
    dead = false,
    lastT = "",
    debT: ReturnType<typeof setTimeout> | undefined,
    rfT: ReturnType<typeof setTimeout> | undefined;

  const renderAll = () => {
      dead || view.render(s);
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
          d: `${e instanceof Error ? e.message : e || "Err"}`,
        },
      }),
    visOk = () => !dead && !dc.hidden && !s.col && s.vis,
    wPk = () => (s.ws.unlocked ? s.ws.publicKey : null),
    cPx = () => s.lpx || s.tk?.priceUsd || s.an?.priceUsd || 0,
    q = <T>(m: Parameters<typeof send>[0]) => send<T>(m).catch(() => undefined),
    refreshW = async () => {
      const ws = await q<WalletStatusData>({ type: "GET_WALLET_STATUS" });
      if (dead) return;
      if (ws) s.ws = ws;
      const m = s.m;
      if (!s.pp?.enabled && !wPk()) return set({ pos: null });
      m &&
        void q<HudTokenPosition>({
          type: "GET_TOKEN_POSITION",
          mint: m,
        }).then((p) => {
          if (
            dead ||
            s.m !== m ||
            !p ||
            ![p.sol, p.token, p.tokenUsd].every(isN)
          )
            return;
          const { solPriceUsd: sp, investedSol: iv, entryPriceUsd: ep } = p,
            u: Partial<HudModel> = { pos: p };
          if (isN(sp) && sp > 0) u.solPriceUsd = sp;
          if (isN(iv) && iv >= 0) u.bs = iv;
          else if (p.token <= 0) {
            u.bs = 0;
            u.ep = null;
          }
          if (isN(ep) && ep > 0) u.ep = ep;
          set(u);
        });
      renderAll();
    },
    refreshAux = () => {
      if (!visOk()) return;
      void refreshW();
      void q<WalletPreferences>({ type: "GET_PREFERENCES" }).then((p) => {
        if (!dead && p) prefs = p;
      });
    },
    loadAn = async (mint: string, silent?: boolean) => {
      const id = ++seq;
      silent || set({ ld: true });
      const an = await q<TokenAnalysisResponse>({ type: "API_ANALYSIS", mint });
      !dead &&
        id === seq &&
        s.m === mint &&
        set(an ? { an, ld: false } : { ld: false });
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
    subG = (mint: string, wallet: string, entryPriceUsd: number) =>
      q({
        type: "SUBSCRIBE_GUARD",
        subscription: {
          type: "SUBSCRIBE_POSITION",
          wallet,
          mint,
          platform: ad.id,
          entryPriceUsd,
          antiRugEnabled: true,
          trailingStopEnabled: false,
          trailingStopPct: 15,
          slippageBps: slippagePctToBps(s.cfg.slippagePct),
        },
      }),
    syncG = (antiRugEnabled: boolean) => {
      const m = s.m,
        w = wPk();
      m &&
        w &&
        ((s.pos?.token ?? 0) > 0 || s.bs > 0) &&
        void send({
          type: "UPDATE_GUARD_LEVELS",
          subscription: {
            type: "UPDATE_POSITION_LEVELS",
            wallet: w,
            mint: m,
            antiRugEnabled,
          },
        }).catch(() => {
          const px = s.ep ?? cPx();
          antiRugEnabled && px > 0 && void subG(m, w, px);
        });
    },
    trade = async (side: "buy" | "sell", val: number) => {
      const { m, pos, cfg, pp } = s,
        w = wPk(),
        isB = side === "buy",
        isP = !!pp?.enabled;
      if (!m || (!isP && (!w || !prefs)))
        return fail(
          "Not Ready",
          !m ? "Open token" : !s.ws.unlocked ? "Unlock" : "Loading",
        );
      if (!isB && pos && pos.token <= 0 && s.bs <= 0 && s.ep === null)
        return fail("No Position", "0 tokens");
      if (isB && pos && pos.sol < val)
        return fail("Insufficient SOL", `${pos.sol.toFixed(4)} SOL`);
      set({ by: `${side}-${val}` });
      try {
        const fill = cPx(),
          stale = () => dead || s.m !== m,
          base = {
            mint: m,
            side,
            platform: ad.id,
            ...(isB ? { amountSol: val } : { sellPct: val }),
            slippageBps: slippagePctToBps(cfg.slippagePct),
            priorityFeeLamports: priorityFeeToLamports(cfg.priorityFee),
            jitoTipLamports: cfg.mevProtect
              ? Math.max(prefs?.jitoTipLamports ?? 0, 1e5)
              : 0,
          },
          act = isB ? `Bought ${val} SOL` : `Sold ${val}%`;
        let bs = s.bs,
          ep = s.ep,
          gPx = fill,
          to: HudModel["to"];
        if (isP) {
          const r = await send<PaperTradeResult>({
            type: "PAPER_TRADE",
            ...base,
            ...(fill > 0 ? { priceUsd: fill } : {}),
          });
          if (stale()) return;
          bs = r.investedSol;
          ep = r.entryPriceUsd;
          gPx = r.execPriceUsd;
          if (pp) s.pp = { ...pp, solBalance: r.solBalance };
          to = {
            k: "s",
            t: `${act} (PAPER)`,
            d: `$${r.execPriceUsd.toPrecision(3)}`,
          };
        } else {
          const b = await send<BuildTxResponse>({
            type: "API_BUILD_TX",
            body: { wallet: w!, ...base, referralCode: prefs!.referralCode },
          });
          if (stale()) return;
          const sg = await send<SignedTxResult>({
            type: "SIGN_AND_SEND_TX",
            requestId: b.requestId,
            unsignedTxBase64: b.unsignedTxBase64,
          });
          if (stale()) return;
          const all = !isB && val === 100;
          bs = isB ? s.bs + val : all ? 0 : s.bs * (1 - val / 100);
          ep = all
            ? null
            : isB && fill > 0
              ? s.ep && s.bs > 0
                ? bs / (s.bs / s.ep + val / fill)
                : fill
              : s.ep;
          const ok = !sg.confirmationPending;
          to = {
            k: ok ? "s" : "i",
            t: `${ok ? act : "Pending"} (${sg.mode.toUpperCase()})`,
            d: `${b.feeBreakdown.appliedTierBps}bps · ${sg.signature.slice(0, 6)}`,
          };
          clearTimeout(rfT);
          rfT = setTimeout(() => !stale() && void refreshW(), 2500);
        }
        !isP &&
          isB &&
          cfg.antiRugEnabled &&
          w &&
          gPx > 0 &&
          void subG(m, w, gPx);
        set({ bs, ep, to });
        void refreshW();
      } catch (e) {
        fail("Trade", e);
      } finally {
        dead || set({ by: null });
      }
    },
    svC = (cfg: HudTradeSettings) => {
      s.cfg = cfg;
      void saveHudSettings(cfg);
      renderAll();
    },
    svL = (lay: HudLayoutState) => {
      s.lay = lay;
      s.col = lay.minimized;
      void saveHudLayout(lay);
    },
    setCol = (col: boolean) => {
      svL({ ...s.lay, minimized: col });
      renderAll();
      col || refreshAux();
    },
    ch = typeof chrome < "u" ? chrome : undefined,
    cr = ch?.runtime,
    rt = cr?.onMessage,
    stEv = ch?.storage?.onChanged,
    view = createHudView(sr, {
      col: setCol,
      cls() {
        set({ vis: false });
        void q({ type: "CLOSE_HUD" });
        opts.onRequestClose?.();
      },
      cp: () =>
        s.ws.publicKey &&
        void navigator.clipboard?.writeText(s.ws.publicKey).catch(() => {}),
      trd: (side, v) => void trade(side, v),
      ar: () => {
        const next = !s.cfg.antiRugEnabled;
        svC({ ...s.cfg, antiRugEnabled: next });
        void syncG(next);
      },
      saveCfg: svC,
      saveLay: svL,
      findChart: () => ad.findChartContainer?.(dc) ?? null,
      dto: () => set({ to: null }),
    }),
    syncTitlePx = () => {
      const t = dc.title;
      if (!visOk() || !s.m || t === lastT) return;
      lastT = t;
      const m = t.match(/\$(\d+(?:\.\d+)?)([₀-₉]+)?(\d*)([KMB])?/i);
      if (!m) return;
      const u = m[4]?.toUpperCase(),
        v = m[2]
          ? +`0.${"0".repeat(Math.min(18, +m[2].replace(/./g, (c) => `${c.charCodeAt(0) - 8320}`)))}${m[3] || 0}`
          : +m[1]! * 1e3 ** (u ? "KMB".indexOf(u) + 1 : 0),
        an = s.an,
        ap = an?.priceUsd,
        r = s.ep || ap || 0,
        e = an?.marketCapUsd && ap ? (v * ap) / an.marketCapUsd : 0,
        ok = (x: number) => r > 0 && x / r >= 0.05 && x / r <= 20,
        px = ok(v) ? v : ok(e) ? e : 0;
      if (px > 0 && px !== s.lpx) {
        s = { ...s, lpx: px };
        view.patchLive!(s);
      }
    },
    onKey = (e: Event) => {
      const k = e as KeyboardEvent,
        tg = (k.composedPath?.()[0] ?? k.target) as HTMLElement | null;
      if (
        k.altKey &&
        !k.ctrlKey &&
        !k.metaKey &&
        k.key.toLowerCase() === "g" &&
        !tg?.isContentEditable &&
        !/INPUT|TEXTAREA|SELECT/.test(tg?.tagName ?? "")
      ) {
        k.preventDefault();
        if (!s.vis) {
          opts.onOpen?.();
          s.vis = true;
          setCol(false);
        } else setCol(!s.col);
      }
    },
    rAn = () => visOk() && s.m && void loadAn(s.m, true),
    onVis = () => {
      if (visOk()) {
        refreshAux();
        rAn();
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
      const xe = msg.execution as GuardExecution | undefined,
        ev = msg.event,
        same = Boolean(s.m && "mint" in ev && ev.mint === s.m);
      if (
        xe &&
        !/^(signed|failed|locked)\|(mock|live)$/.test(`${xe.status}|${xe.mode}`)
      )
        return;
      if (
        ev.type === "PRICE_TICK" &&
        same &&
        [ev.priceUsd, ev.pnlPct, ev.devHoldingPct].every(isN)
      ) {
        s = { ...s, tk: ev as GuardPriceTickEvent, lpx: undefined };
        view.patchLive!(s);
      } else if (
        (ev.type === "EXECUTE_AUTO_EXIT" || ev.type === "FIRE_ARMED_EXIT") &&
        same &&
        typeof ev.reason === "string" &&
        isN(ev.currentPriceUsd)
      ) {
        const st = xe?.status,
          ok = st === "signed";
        set({
          col: false,
          ex: ev as ExitAlertEvent,
          xe,
          to: {
            k: ok ? "s" : "e",
            t: `Auto-Exit ${st ? st[0]!.toUpperCase() + st.slice(1) : "Failed"}${ok ? ` (${ev.reason})` : ""}`,
            d: ok
              ? `Signed ${ev.type === "FIRE_ARMED_EXIT" ? 100 : ev.sellPct}% @ $${ev.currentPriceUsd}`
              : (xe?.error ?? "Err"),
          },
        });
      } else if (ev.type === "GUARD_WARNING" && (!ev.mint || same))
        set({ to: { k: "e", t: `Guard (${ev.code})`, d: ev.message } });
    },
    onSt = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (dead || area !== "local") return;
      const g = (k: string) => changes[k]?.newValue;
      if (HUD_SETTINGS_KEY in changes)
        set({ cfg: sanitizeHudSettings(g(HUD_SETTINGS_KEY)) });
      if (HUD_LAYOUT_KEY in changes) {
        let nL = sanitizeHudLayout(g(HUD_LAYOUT_KEY));
        const rst = !!nL.resetNonce && nL.resetNonce !== lastRst;
        if (rst) {
          lastRst = nL.resetNonce!;
          opts.onOpen?.();
          nL = { ...nL, minimized: false };
        }
        view.applyLayout?.(nL);
        set({ ...(rst ? { vis: true } : {}), col: nL.minimized, lay: nL });
        rst && refreshAux();
      }
      if (PAPER_STORAGE_KEY in changes) {
        const nv = g(PAPER_STORAGE_KEY) as PaperStateSnapshot | undefined,
          en = !!nv?.enabled;
        set({
          pp: nv ? { ...nv, enabled: en } : null,
          ...(en !== !!s.pp?.enabled ? { bs: 0, ep: null, pos: null } : {}),
        });
        void refreshW();
      }
    };

  void Promise.all([
    loadHudSettings(),
    loadHudLayout(),
    q<PaperStateSnapshot>({ type: "GET_PAPER_STATE" }),
  ]).then(([cfg, lay, pp]) => {
    if (dead) return;
    lastRst = lay.resetNonce ?? 0;
    view.applyLayout?.(lay);
    set({ cfg, lay, col: lay.minimized, pp: pp ?? null });
    if (!lay.minimized) refreshAux();
  });

  const ivs = [
    setInterval(refreshAux, 5e3),
    setInterval(rAn, 8e3),
    setInterval(syncTitlePx, 250),
  ];
  rEv(true);
  renderAll();
  refreshAux();
  if (s.m) sched(s.m);

  const ctrl: HudRuntimeController = {
    setMint(next) {
      if (!dead && next !== s.m) {
        seq++;
        lastT = "";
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
        vis && refreshAux();
      }
    },
    getShadowRoot: () => sr,
    destroy() {
      if (dead) return;
      dead = true;
      seq++;
      [debT, rfT].map(clearTimeout);
      ivs.map(clearInterval);
      rEv(false);
      view.destroy();
      stopHost();
      host.remove();
      if (gt.__vhTok === tok) delete gt.__vhTok;
    },
  };
  stopHost = maintainHudHost(host, tok, () => ctrl.destroy());
  return ctrl;
}
