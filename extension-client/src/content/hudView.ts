import type {
  GuardAutoExitEvent,
  GuardFireArmedExitEvent,
  GuardPriceTickEvent,
  TokenAnalysisResponse,
  TradingPlatform,
  UserStatsResponse,
} from "../../../shared-contracts/api-types";
import {
  clampHudWidth,
  DEFAULT_HUD_LAYOUT,
  DEFAULT_HUD_SETTINGS,
  type HudGasTier,
  type HudLayoutState,
  type HudPriorityFee,
  type HudTradeSettings,
} from "../shared/hudConfig";
import type {
  GuardExecution,
  HudTokenPosition,
  WalletStatusData,
} from "../shared/hudProtocol";
import { HUD_STYLES } from "./hudStyles";
import type { TacticalLevelPatch } from "./tacticalRail";

export type ExitAlertEvent = GuardAutoExitEvent | GuardFireArmedExitEvent;
export interface HudToast {
  readonly k: "s" | "e" | "i";
  readonly t: string;
  readonly d: string;
}
export interface HudModel {
  pl: TradingPlatform;
  lb: string;
  m: string | null;
  col: boolean;
  vis: boolean;
  hr?: boolean;
  an: TokenAnalysisResponse | null;
  ld: boolean;
  ae?: string | null;
  re?: string | null;
  ws: Pick<
    WalletStatusData,
    "exists" | "unlocked" | "publicKey" | "wsConnected"
  >;
  st?: UserStatsResponse | null;
  ar?: boolean;
  tr?: boolean;
  sl?: number;
  tp?: number;
  slU?: number | null;
  ep: number | null;
  tk: GuardPriceTickEvent | null;
  bs: number;
  pos: HudTokenPosition | null;
  ex: ExitAlertEvent | null;
  xe?: GuardExecution;
  to: HudToast | null;
  by: string | null;
  md?: "mock" | "live" | null;
  cfg: HudTradeSettings;
  lay: HudLayoutState;
  solPriceUsd?: number;
}
export interface HudActions {
  col(v: boolean): void;
  cls(): void;
  cp(): void;
  cpW?(): void;
  rf?(): void;
  trd(side: "buy" | "sell", v: number): void;
  ar?(): void;
  tr?(): void;
  lv?(p: TacticalLevelPatch): void;
  sim?(): void;
  dto(): void;
  saveCfg?(next: HudTradeSettings): void;
  saveLay?(next: HudLayoutState): void;
}
export interface HudViewHandle {
  render(s: HudModel): void;
  applyLayout?(lay: HudLayoutState): void;
  destroy(): void;
}

const M = Math,
  R = M.round,
  F = Number.isFinite,
  NS = "http://www.w3.org/2000/svg",
  TB = "velti-trade-btn",
  PB = "velti-primary-btn",
  SB = "velti-secondary-btn",
  SLIPS = [1, 2.5, 5, 10] as const,
  PRIOS: readonly HudPriorityFee[] = ["fast", "turbo", "ultra"],
  GASES: readonly HudGasTier[] = ["low", "fast", "max"],
  IC: Record<string, readonly [string, string?, 1?]> = {
    gr: [
      "M1 1h2v2H1zm4 0h2v2H5zM1 6h2v2H1zm4 0h2v2H5zM1 11h2v2H1zm4 0h2v2H5z",
      "0 0 8 14",
      1,
    ],
    pi: ["M10 2l4 4-3 3 .5 2.5L9 10 5 14l4-4-2.5-2.5L9 7z"],
    cp: ["M5.5 5.5h7v8h-7zM3.5 10.5h-1v-8h7v1"],
    ck: ["M3 8.5l3 3 7-7"],
    ge: [
      "M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0-10v2m0 10v2M3 10h2m10 0h2M5 5l1.5 1.5m7 7L15 15M15 5l-1.5 1.5m-7 7L5 15",
      "0 0 20 20",
    ],
    pe: ["M11.5 2l2.5 2.5-8 8-3 1 1-3zM9.5 4l2.5 2.5"],
    x: ["M4 4l8 8M12 4l-8 8"],
    bk: ["M12.5 8h-9m4-4L3.5 8l4 4"],
    cv: ["M3 4.5L6 7.5l3-3", "0 0 12 12"],
    so: [
      "M4 14.5h15.5l-2.5 3H1.5zM1.5 8.5H17l2.5 3H4zM4 2.5h15.5l-2.5 3H1.5z",
      "0 0 24 20",
      1,
    ],
    rz: ["M11 3L3 11M11 7L7 11M11 10.5l-.5.5", "0 0 12 12"],
  };

type C = Node | string | false | null | undefined;
const dc = document,
  sa = (e: Element, a: Record<string, string>) => {
    for (const k in a) e.setAttribute(k, a[k]!);
  },
  h = <K extends keyof HTMLElementTagNameMap>(
    t: K,
    c?: string,
    k?: C | readonly C[],
    a?: Record<string, string>,
  ) => {
    const n = dc.createElement(t);
    if (c) n.className = c;
    if (a) sa(n, a);
    if (k !== undefined)
      for (const x of Array.isArray(k) ? k : [k]) if (x) n.append(x);
    return n;
  },
  d = (c?: string, k?: C | readonly C[], a?: Record<string, string>) =>
    h("div", c, k, a),
  sp = (t: string, c?: string) => h("span", c, t),
  ip = (a: Record<string, string>, c?: string) =>
    h("input", c, undefined, { type: "text", inputmode: "decimal", ...a }),
  bt = (
    c: string,
    k: C | readonly C[],
    fn: () => void,
    al?: string,
    dis?: boolean,
    a?: Record<string, string>,
  ) => {
    const b = h("button", c, k, al ? { ...a, "aria-label": al } : a);
    b.type = "button";
    if (dis) b.disabled = true;
    b.onclick = fn;
    return b;
  },
  ns = (t: string) => dc.createElementNS(NS, t),
  ic = (k: keyof typeof IC, w = 15, ht = w, col?: string) => {
    const [p, vb = "0 0 16 16", fl] = IC[k]!,
      s = ns("svg"),
      e = ns("path");
    sa(s, {
      viewBox: vb,
      width: `${w}`,
      height: `${ht}`,
      "aria-hidden": "true",
    });
    if (col) s.style.color = col;
    sa(
      e,
      fl
        ? { d: p, fill: "currentColor" }
        : {
            d: p,
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.8",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          },
    );
    s.appendChild(e);
    return s;
  },
  fx = (v: number, n = 2) => v.toFixed(n),
  cap = (s: string) => s[0]!.toUpperCase() + s.slice(1),
  fn0 = (v: number) => (Number.isInteger(v) ? `${v}` : `${+v.toFixed(4)}`),
  ft = (v: number) =>
    v >= 1e6
      ? `${fx(v / 1e6)}M`
      : v >= 1e3
        ? `${fx(v / 1e3, 1)}K`
        : fx(v, v >= 100 ? 0 : 2);

export const usd = (v: number) =>
  !F(v) || v <= 0
    ? "$0.00"
    : v >= 1
      ? `$${v >= 1e6 ? `${fx(v / 1e6)}M` : v >= 1e3 ? `${fx(v / 1e3)}K` : fx(v)}`
      : `$${v.toPrecision(3)}`;

export const dragEv = (
  on: boolean,
  mv: (e: PointerEvent) => void,
  up: () => void,
) => {
  const f = on ? addEventListener : removeEventListener;
  f("pointermove", mv);
  f("pointerup", up);
  f("pointercancel", up);
  f("blur", up);
};

export function createHudView(sr: ShadowRoot, cb: HudActions): HudViewHandle {
  try {
    const s0 = new CSSStyleSheet();
    s0.replaceSync(HUD_STYLES);
    sr.adoptedStyleSheets = [s0];
  } catch {
    sr.appendChild(h("style", undefined, HUD_STYLES));
  }

  const wrap = d("w"),
    st0 = wrap.style;
  sr.appendChild(wrap);

  let md: "m" | "s" | "p" = "m",
    lay: HudLayoutState = { ...DEFAULT_HUD_LAYOUT },
    x = 9e3,
    y = 9e3,
    hp = false,
    cpOk = false,
    cpT: ReturnType<typeof setTimeout> | undefined,
    dg: [number, number, number, number, number, boolean] | null = null,
    rz: [number, number] | null = null,
    raf = 0,
    last: HudModel | null = null,
    pend: HudModel | null = null,
    pf: "b" | "s" | null = null,
    cD: HudTradeSettings = { ...DEFAULT_HUD_SETTINGS },
    cS = "",
    cE: string | null = null,
    bD: string[] = [],
    sD: string[] = [],
    pE: string | null = null;

  const cl = (v: number, mx: number) => M.min(M.max(8, mx), M.max(8, v)),
    pos = () => {
      const iw = innerWidth || 1280,
        ih = innerHeight || 720,
        w = lay.minimized ? wrap.offsetWidth || 180 : clampHudWidth(lay.width),
        ht = wrap.offsetHeight || (lay.minimized ? 36 : 330);
      if (!hp) {
        x = iw - w - 16;
        y = M.max(16, ih - ht - 24);
      }
      x = cl(x, iw - w - 8);
      y = cl(y, ih - ht - 8);
      st0.transform = `translate3d(${R(x)}px,${R(y)}px,0)`;
    },
    svL = (p: Partial<HudLayoutState>) => {
      lay = { ...lay, ...p, width: clampHudWidth(p.width ?? lay.width) };
      if (last) last = { ...last, lay };
      cb.saveLay?.(lay);
    },
    min = (v: boolean) => {
      svL({ minimized: v });
      cb.col(v);
    },
    onMv = (e: PointerEvent) => {
      if (!rz && !dg) return;
      if (!e.buttons) return onUp();
      if (rz) {
        const nw = clampHudWidth(rz[1] + e.clientX - rz[0]);
        if (nw !== lay.width) {
          lay = { ...lay, width: nw };
          const c = wrap.querySelector<HTMLElement>(".velti-hud");
          if (c) {
            c.style.width = `${nw}px`;
            c.classList.toggle("nw", nw <= 375);
          }
          pos();
        }
        return;
      }
      const dx = e.clientX - dg![0],
        dy = e.clientY - dg![1];
      if (dx * dx + dy * dy > 16) dg![4] = 1;
      hp = true;
      x = dg![2] + dx;
      y = dg![3] + dy;
      raf ||= requestAnimationFrame(() => {
        raf = 0;
        pos();
      });
    },
    onUp = () => {
      const wasC = dg && !dg[4] && dg[5];
      if (!rz && !dg) return;
      const w0 = lay.width;
      rz = dg = null;
      wrap.className = "w";
      dragEv(false, onMv, onUp);
      pos();
      svL({ x: R(x), y: R(y), width: w0 });
      if (pend) {
        const p = pend;
        pend = null;
        draw(p);
      }
      if (wasC) min(false);
    },
    capP = (e: HTMLElement, id: number) => {
      try {
        e.setPointerCapture(id);
      } catch {}
    },
    bindD = (el: HTMLElement, isC = false) => {
      el.onpointerdown = (e) => {
        if (
          lay.pinned ||
          e.button ||
          (e.target as HTMLElement | null)?.closest("button,input")
        )
          return;
        e.preventDefault();
        dg = [e.clientX, e.clientY, x, y, 0, isC];
        wrap.className = "w dg";
        capP(el, e.pointerId);
        dragEv(true, onMv, onUp);
      };
    },
    go = (m: "m" | "s" | "p", s: HudModel, f?: "b" | "s") => {
      if (m === "s") {
        cD = { ...s.cfg };
        cS = SLIPS.includes(s.cfg.slippagePct as 1 | 2.5 | 5 | 10)
          ? ""
          : fn0(s.cfg.slippagePct);
        cE = null;
      } else if (m === "p") {
        bD = s.cfg.buyPresets.map(fn0);
        sD = s.cfg.sellPresets.map(fn0);
        pE = null;
        pf = f ?? "b";
      }
      md = m;
      draw(s);
    },
    wChip = (s: HudModel) => {
      const pk = s.ws.publicKey;
      return bt(
        "wc",
        [
          sp(
            cpOk
              ? "Copied"
              : s.ws.unlocked && pk
                ? pk.length <= 11
                  ? pk
                  : `${pk.slice(0, 4)}...${pk.slice(-4)}`
                : s.ws.exists
                  ? "Locked"
                  : "No Wallet",
          ),
          ic(cpOk ? "ck" : "cp", 13),
        ],
        () => {
          if (!pk) return;
          (cb.cpW ?? cb.cp)();
          cpOk = true;
          clearTimeout(cpT);
          if (last) draw(last);
          cpT = setTimeout(() => {
            cpOk = false;
            if (last) draw(last);
          }, 1400);
        },
        "Copy wallet address",
        !pk,
      );
    },
    hdr = (l: readonly C[], r: readonly C[]) => {
      const e = d(`h${lay.pinned ? " p" : ""}`, [
        d("f", [h("span", "gr", ic("gr", 8, 14)), ...l]),
        d("f", r),
      ]);
      bindD(e);
      return e;
    };

  const draw = (s: HudModel) => {
    last = s;
    if ((dg || rz) && s.vis && !s.ex) {
      pend = s;
      return;
    }
    pend = null;
    st0.display = s.vis ? "block" : "none";
    if (!s.vis) return wrap.replaceChildren();

    lay = {
      ...s.lay,
      width: clampHudWidth(s.lay.width),
      minimized: s.col || s.lay.minimized,
    };
    if (!hp && lay.x !== null && lay.y !== null) {
      x = lay.x;
      y = lay.y;
      hp = true;
    }

    const cfg = s.cfg,
      pin = lay.pinned,
      sym = s.an?.symbol ?? "TOKEN",
      px = s.tk?.priceUsd ?? s.an?.priceUsd ?? 0;

    if (lay.minimized) {
      const cp = d(`cp${pin ? " p" : ""}`, [
        h("span", "gr", ic("gr", 8, 14)),
        h("span", "dt"),
        sp("VELTI HUD", "t"),
        s.m ? sp(sym, "mu") : null,
        bt("co", "Open", () => min(false), "Open HUD"),
      ]);
      bindD(cp, true);
      wrap.replaceChildren(cp);
      return pos();
    }

    const w = clampHudWidth(lay.width),
      dis = !s.m || s.by !== null,
      kids: C[] = [],
      ib = (
        k: keyof typeof IC,
        fn: () => void,
        al: string,
        on?: boolean,
        sz = 15,
      ) => bt(on ? "ib on" : "ib", ic(k, sz), fn, al),
      clsB = ib("x", () => min(true), "Close HUD"),
      bkB = ib("bk", () => go("m", s), "Back to Main HUD"),
      geB = (on?: boolean) =>
        ib("ge", () => go(on ? "m" : "s", s), "HUD Settings", on, 16),
      peB = (on?: boolean) =>
        ib("pe", () => go(on ? "m" : "p", s, "b"), "Edit Presets", on),
      ftB = (l1: string, f1: () => void, l2: string, f2: () => void) =>
        d("ft g2", [bt(SB, l1, f1), bt(PB, l2, f2)]),
      sw = (l: string, on: boolean, fn: () => void, al = l, c = "tc") =>
        d(c, [
          sp(l, "tl"),
          bt("sw", h("span", "sk"), fn, al, false, {
            role: "switch",
            "aria-checked": `${on}`,
          }),
        ]);

    if (s.ex) {
      const es =
        s.xe?.status === "signed"
          ? "Signed"
          : s.xe?.status === "locked"
            ? "Locked"
            : "Failed";
      kids.push(
        d("al", [
          sp(
            `Auto-Exit ${es} (${s.ex.reason} -${fx(M.abs(s.ex.dumpPct), 1)}%)`,
          ),
          bt("co", "Exit 100%", () => cb.trd("sell", 100), undefined, dis),
        ]),
      );
    }

    if (md === "s") {
      const ci = ip(
        { placeholder: "Custom %", "aria-label": "Custom slippage percent" },
        `cs${cS ? " on" : ""}`,
      );
      ci.value = cS;
      ci.oninput = () => {
        cS = ci.value;
        const n = +cS,
          ok = F(n) && n >= 0.1 && n <= 99;
        cE = !cS.trim() || ok ? null : "Slippage 0.1%–99%";
        if (ok) setC({ slippagePct: R(n * 100) / 100 }, 0);
        ci.classList.toggle("on", Boolean(cS.trim()) && ok);
      };
      const seg = <T extends string>(
          opts: readonly T[],
          cur: T,
          fn: (v: T) => void,
        ) =>
          d(
            "seg",
            opts.map((id) =>
              bt(`sg${cur === id ? " on" : ""}`, cap(id), () => {
                fn(id);
                draw(s);
              }),
            ),
          ),
        rw = (l: string, k: C, x = "") => d(`rw${x}`, [sp(l, "sn"), k]),
        setC = (p: Partial<HudTradeSettings>, r = 1) => {
          cD = { ...cD, ...p };
          if (r) draw(s);
        };
      kids.push(
        hdr([bkB, sp("HUD SETTINGS", "t")], [geB(true), clsB]),
        d("sbd", [
          rw(
            "Slippage",
            d("f6", [
              d(
                "seg",
                SLIPS.map((v) =>
                  bt(
                    `sg pct${!cS && cD.slippagePct === v ? " on" : ""}`,
                    `${fn0(v)}%`,
                    () => {
                      cS = "";
                      cE = null;
                      setC({ slippagePct: v });
                    },
                  ),
                ),
              ),
              ci,
            ]),
          ),
          rw(
            "Priority Fee",
            seg(PRIOS, cD.priorityFee, (v) => setC({ priorityFee: v }, 0)),
          ),
          rw(
            "Gas",
            seg(GASES, cD.gas, (v) => setC({ gas: v }, 0)),
            " l",
          ),
        ]),
        d(
          "tg g3",
          (
            [
              ["MEV Protect", "mevProtect"],
              ["Auto-Retry", "autoRetry"],
              ["Instant Sell", "instantSell"],
            ] as const
          ).map(([l, k]) => sw(l, cD[k], () => setC({ [k]: !cD[k] }))),
        ),
        cE ? d("er", cE) : null,
        ftB(
          "Reset",
          () => {
            cD = {
              ...DEFAULT_HUD_SETTINGS,
              buyPresets: cfg.buyPresets,
              sellPresets: cfg.sellPresets,
            };
            cS = "";
            cE = null;
            cb.saveCfg?.(cD);
            draw({ ...s, cfg: cD });
          },
          "Save Settings",
          () => {
            if (cE) return draw(s);
            cb.saveCfg?.(cD);
            go("m", { ...s, cfg: cD });
          },
        ),
      );
    } else if (md === "p") {
      let fEl: HTMLInputElement | null = null;
      const sls = (
        arr: string[],
        suf: string,
        lo: number,
        hi: number,
        fk: "b" | "s",
        al: string,
      ) =>
        d(
          "g4",
          [0, 1, 2, 3].map((i) => {
            const inp = ip({
              "aria-label": `${al} ${i + 1} ${suf === "%" ? "percent" : suf}`,
            });
            inp.value = arr[i]!;
            inp.oninput = () => {
              arr[i] = inp.value;
              const n = +inp.value;
              inp.parentElement?.classList.toggle(
                "bd",
                !F(n) || n < lo || n > hi,
              );
            };
            if (i === 0 && pf === fk) fEl = inp;
            return d("sl", [inp, sp(suf, suf === "%" ? "u pct" : "u")]);
          }),
        );
      kids.push(
        hdr(
          [bkB, sp("EDIT PRESETS", "t"), h("span", "dt")],
          [wChip(s), geB(), peB(true), clsB],
        ),
        d("pb", [
          d("", [
            d("sh", [
              d("f6", [sp("Buy Amounts", "lb"), sp("SOL", "mu")]),
              sp("Click any slot to edit", "mu"),
            ]),
            sls(bD, "SOL", 1e-4, 1e3, "b", "Buy preset"),
          ]),
          d("", [
            d("sh", [d("f6", [sp("Sell Percentages", "lb"), sp("%", "pct")])]),
            sls(sD, "%", 1, 100, "s", "Sell preset"),
          ]),
        ]),
        pE ? d("er", pE) : null,
        ftB(
          "Cancel",
          () => {
            pE = null;
            go("m", s);
          },
          "Save Presets",
          () => {
            const bn = bD.map((v) => +v.trim()),
              sn = sD.map((v) => +v.trim());
            pE = bn.some((n) => !F(n) || n <= 0 || n > 1e3)
              ? "Buy amounts must be > 0"
              : sn.some((n) => !F(n) || n < 1 || n > 100)
                ? "Sell % must be between 1% and 100%"
                : null;
            if (pE) return draw(s);
            const nc: HudTradeSettings = {
              ...cfg,
              buyPresets: [bn[0]!, bn[1]!, bn[2]!, bn[3]!],
              sellPresets: [sn[0]!, sn[1]!, sn[2]!, sn[3]!],
            };
            cb.saveCfg?.(nc);
            go("m", { ...s, cfg: nc });
          },
        ),
      );
      if (fEl) {
        const t: HTMLInputElement = fEl;
        pf = null;
        queueMicrotask(() => {
          t.focus();
          t.setSelectionRange(99, 99);
        });
      }
    } else {
      const solB = s.pos?.sol ?? 0,
        solP = s.solPriceUsd && s.solPriceUsd > 0 ? s.solPriceUsd : 150,
        tokQ = s.pos?.token ?? 0,
        tokU = s.pos?.tokenUsd ?? 0,
        tokS = tokU > 0 ? tokU / solP : 0,
        dPct = s.tk?.pnlPct ?? 0,
        hasP = tokQ > 0 || s.bs > 0,
        inv = M.max(s.bs, 0),
        cur =
          tokS > 0
            ? tokS
            : inv > 0 && s.tk
              ? M.max(0, inv * (1 + s.tk.pnlPct / 100))
              : inv,
        net = hasP ? cur - inv : 0,
        pPct =
          hasP && inv > 0 ? (net / inv) * 100 : hasP && s.tk ? s.tk.pnlPct : 0,
        on = (b: boolean) => (b ? "On" : "Off"),
        ar = cfg.antiRugEnabled,
        mlB = (k: C | readonly C[]) =>
          bt("ml", k, () => go("s", s), "HUD Settings"),
        sec = (
          c: string,
          l: string,
          fk: "b" | "s",
          al: string,
          ex: C,
          srC: C | readonly C[],
          btns: readonly C[],
          ml: C | readonly C[],
        ) =>
          d(c, [
            d("sh", [
              d("f6", [
                sp(l, "lb"),
                bt("eb", ic("pe", 13), () => go("p", s, fk), al),
                ex,
              ]),
              d("sr", srC),
            ]),
            d("g4", btns),
            mlB(ml),
          ]);

      kids.push(
        hdr(
          [
            sp("VELTI HUD", "t"),
            bt(
              `ib${pin ? " po" : ""}`,
              ic("pi", 14),
              () => {
                svL({ pinned: !pin });
                draw({ ...s, lay });
              },
              "Pin HUD",
              false,
              { "aria-pressed": `${pin}` },
            ),
            h("span", "dt"),
          ],
          [wChip(s), geB(), peB(), clsB],
        ),
        d("tr", [
          d("tp", [
            d("av", [
              sym[0]!.toUpperCase(),
              d("am", ic("so", 7, 6, "#FFFFFF")),
            ]),
            sp(sym, "sy"),
            sp(px > 0 ? usd(px) : "$0.00", "px"),
            sp(`${dPct >= 0 ? "+" : ""}${fx(dPct, 1)}%`, "px pct"),
            ic("cv", 11),
          ]),
          d("sb", [ic("so", 15, 12, "#FF4D00"), sp(`${fx(solB)} SOL`)]),
        ]),
        sec(
          "sc",
          "Buy",
          "b",
          "Edit Buy Presets",
          sp("SOL Preset", "mu"),
          ["SOL Bal: ", h("b", undefined, fx(solB))],
          cfg.buyPresets.map((v) =>
            bt(
              TB,
              s.by === `buy-${v}` ? "..." : [sp(fn0(v)), sp("SOL", "u")],
              () => cb.trd("buy", v),
              `Buy ${fn0(v)} SOL`,
              dis,
            ),
          ),
          [
            "Slippage: ",
            sp(`${fn0(cfg.slippagePct)}%`, "pct"),
            ` · Priority: ${cap(cfg.priorityFee)} · MEV Protect: ${on(cfg.mevProtect)}`,
          ],
        ),
        sec(
          "sc s2",
          "Sell",
          "s",
          "Edit Sell Presets",
          null,
          [
            "Position: ",
            ...(tokQ > 0
              ? [
                  h("b", undefined, `${ft(tokQ)} ${sym} (${usd(tokU)})`),
                  " · ",
                  h("b", undefined, `≈ ${fx(tokS)} SOL`),
                ]
              : [h("b", undefined, `0 ${sym}`)]),
          ],
          cfg.sellPresets.map((v, i) =>
            bt(
              i === 3 ? `${PB} pct` : `${TB} pct`,
              s.by === `sell-${v}` ? "..." : `${fn0(v)}%`,
              () => cb.trd("sell", v),
              `Sell ${fn0(v)}%`,
              dis,
            ),
          ),
          `Auto-Retry: ${on(cfg.autoRetry)} · ${cfg.instantSell ? "Instant Sell" : "Instant Sell: Off"} · Gas: ${cap(cfg.gas)}`,
        ),
        s.to
          ? d(`to${s.to.k === "e" ? " e" : ""}`, [
              d("", [h("b", undefined, s.to.t), sp(s.to.d)]),
              bt("ib", ic("x"), cb.dto, "Dismiss"),
            ])
          : null,
        sw(
          `Anti-Rug · ${ar ? (hasP && s.ws.wsConnected ? "Armed" : "On") : "Off"}`,
          ar,
          () => cb.ar?.(),
          "Anti-Rug Protection",
          "ar",
        ),
        d("pw", [
          d("pn", [
            d("pc", [d("pk", "INVESTED"), d("pv", `${fx(inv)} SOL`)]),
            d("pc", [d("pk", "CURRENT"), d("pv", `${fx(cur)} SOL`)]),
            d("pc", [
              d("pk", "NET P&L (SOL)"),
              d(
                "pv",
                !hasP || (M.abs(net) < 1e-4 && M.abs(pPct) < 0.05)
                  ? [sp("0.00 SOL ", "fl"), sp("(0.0%)", "pct")]
                  : [
                      sp(
                        `${net >= 0 ? "▲ +" : "▼ -"}${fx(M.abs(net))} SOL `,
                        net >= 0 ? "up" : "dn",
                      ),
                      sp(
                        `(${net >= 0 ? "+" : "-"}${fx(M.abs(pPct), 1)}%)`,
                        "pct",
                      ),
                    ],
              ),
            ]),
          ]),
        ]),
      );
    }

    const rzg = d(`rz${pin ? " p" : ""}`, ic("rz", 10), {
      "data-testid": "hud-resize-grip",
      "aria-label": "Resize HUD",
    });
    rzg.onpointerdown = (e) => {
      if (pin || e.button) return;
      e.preventDefault();
      e.stopPropagation();
      rz = [e.clientX, lay.width];
      wrap.className = "w rz0";
      capP(rzg, e.pointerId);
      dragEv(true, onMv, onUp);
    };
    kids.push(rzg);

    const card = d(`velti-hud${w <= 375 ? " nw" : ""}`, kids, {
      id: "velti-hud-container",
      "data-view": md,
    });
    card.style.width = `${w}px`;
    wrap.replaceChildren(card);
    pos();
  };

  addEventListener("resize", pos);
  return {
    render: draw,
    applyLayout(n: HudLayoutState) {
      lay = { ...n, width: clampHudWidth(n.width) };
      hp = n.x !== null && n.y !== null;
      if (hp) {
        x = n.x!;
        y = n.y!;
      }
      if (!n.minimized) md = "m";
      if (last) draw({ ...last, lay, col: n.minimized });
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(cpT);
      onUp();
      removeEventListener("resize", pos);
      wrap.remove();
    },
  };
}
