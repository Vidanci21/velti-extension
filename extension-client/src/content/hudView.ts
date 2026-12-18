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
  type HudLayoutState,
  type HudTradeSettings,
} from "../shared/hudConfig";
import type {
  GuardExecution,
  HudTokenPosition,
  PaperStateSnapshot,
  WalletStatusData,
} from "../shared/hudProtocol";
import { HUD_STYLES } from "./hudStyles";

export type ExitAlertEvent = GuardAutoExitEvent | GuardFireArmedExitEvent;
export interface HudToast {
  readonly k: "s" | "e" | "i";
  readonly t: string;
  readonly d: string;
}
export interface HudModel {
  pl?: TradingPlatform;
  lb?: string;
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
  lpx?: number;
  pp?: PaperStateSnapshot | null;
}
export interface HudActions {
  col(v: boolean): void;
  cls(): void;
  cp(): void;
  cpW?(): void;
  rf?(): void;
  trd(side: "buy" | "sell", v: number): void;
  ar?(): void;
  dto(): void;
  saveCfg?(next: HudTradeSettings): void;
  saveLay?(next: HudLayoutState): void;
  findChart?(): HTMLElement | null;
}
export interface HudViewHandle {
  render(s: HudModel): void;
  patchLive?(s: HudModel): void;
  applyLayout?(lay: HudLayoutState): void;
  destroy(): void;
}

const M = Math,
  A = M.abs,
  R = M.round,
  F = Number.isFinite,
  NS = "http://www.w3.org/2000/svg",
  SLIPS = [1, 2.5, 5, 10] as const,
  IC: Record<string, readonly [string, string?, 1?]> = {
    gr: ["M2 2h0m4 0h0M2 7h0m4 0h0M2 12h0m4 0h0", "0 0 8 14"],
    pi: ["M10 2l4 4-3 3 .5 2.5L9 10 5 14l4-4-2.5-2.5L9 7z"],
    cp: ["M5.5 5.5h7v8h-7zM3.5 10.5h-1v-8h7v1"],
    ge: [
      "M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M8 1v2m0 10v2M1 8h2m10 0h2M3 3l1.5 1.5m7 7L13 13m0-10-1.5 1.5m-7 7L3 13",
    ],
    pe: ["M11.5 2l2.5 2.5-8 8-3 1 1-3zM9.5 4l2.5 2.5"],
    x: ["M4 4l8 8M12 4l-8 8"],
    bk: ["M12.5 8h-9m4-4L3.5 8l4 4"],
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
    for (const x of Array.isArray(k) ? k : [k]) x && n.append(x);
    return n;
  },
  d = (c?: string, k?: C | readonly C[], a?: Record<string, string>) =>
    h("div", c, k, a),
  sp = (t: string, c?: string) => h("span", c, t),
  ip = (a: Record<string, string>, c?: string) =>
    h("input", c, "", { type: "text", inputmode: "decimal", ...a }),
  bt = (
    c: string,
    k: C | readonly C[],
    fn: () => void,
    al?: string,
    dis?: boolean,
    a?: Record<string, string>,
  ) =>
    Object.assign(h("button", c, k, al ? { ...a, "aria-label": al } : a), {
      type: "button",
      disabled: !!dis,
      onclick: fn,
    }),
  ns = (t: string) => dc.createElementNS(NS, t),
  ic = (k: keyof typeof IC, w = 15, ht = w) => {
    const [p, vb = "0 0 16 16", fl] = IC[k]!,
      s = ns("svg"),
      e = ns("path");
    sa(s, { viewBox: vb, width: `${w}`, height: `${ht}` });
    sa(e, fl ? { d: p, fill: "currentColor" } : { d: p });
    s.append(e);
    return s;
  },
  fx = (v: number, n = 2) => v.toFixed(n),
  fS = (v: number, a = A(v)) => fx(v, a && a < 0.1 ? 4 : a && a < 1 ? 3 : 2),
  cap = (s: string) => s[0]!.toUpperCase() + s.slice(1),
  fn0 = (v: number) => (Number.isInteger(v) ? `${v}` : `${+v.toFixed(4)}`),
  ft = (v: number) =>
    v >= 1e6
      ? `${fx(v / 1e6)}M`
      : v >= 1e3
        ? `${fx(v / 1e3, 1)}K`
        : fx(v, v >= 100 ? 0 : 2);

const usd = (v: number) =>
  !F(v) || v <= 0
    ? "$0.00"
    : v >= 1
      ? `$${v >= 1e3 ? ft(v) : fx(v)}`
      : `$${v.toPrecision(3)}`;

const onEv = (
  on: boolean,
  list: readonly (readonly [string, EventListener, boolean?])[],
) =>
  list.map(([ev, fn, cap]) =>
    (on ? addEventListener : removeEventListener)(ev, fn, cap),
  );

export function createHudView(sr: ShadowRoot, cb: HudActions): HudViewHandle {
  const wrap = d("w"),
    st0 = wrap.style,
    ov = d("ov"),
    ovS = ov.style,
    ovLn = d("ovl"),
    ovPg = sp("", "ovp");
  ov.append(ovLn, ovPg);
  sr.append(h("style", "", HUD_STYLES), ov, wrap);

  let md: "m" | "s" | "p" = "m",
    lay: HudLayoutState = { ...DEFAULT_HUD_LAYOUT },
    x = -1,
    y = -1,
    dg: [number, number, number, number, number, boolean] | null = null,
    rz: [number, number] | null = null,
    raf = 0,
    last: HudModel | null = null,
    pend: HudModel | null = null,
    cD: HudTradeSettings = { ...DEFAULT_HUD_SETTINGS },
    cS = "",
    cE: string | null = null,
    bD: string[] = [],
    sD: string[] = [],
    pE: string | null = null,
    liveEls: readonly HTMLElement[] | null = null,
    axM: string | null = null,
    ax:
      | readonly [
          number,
          number,
          number,
          number,
          number,
          number,
          HTMLIFrameElement | null,
        ]
      | null = null;

  const qFr = () => dc.querySelectorAll("iframe"),
    grI = () => h("span", "gr", ic("gr", 8, 14)),
    dt = () => h("span", "dt"),
    pingAx = () => {
      try {
        const m = { __agAxReq: 1 };
        postMessage(m, "*");
        for (const f of qFr()) f.contentWindow?.postMessage(m, "*");
      } catch {}
    },
    onAx = (ev: MessageEvent) => {
      const d0 = ev.data as { __agAx?: unknown; f?: number[] } | null,
        f = d0?.f;
      if (d0?.__agAx !== 1 || f?.length !== 6 || !f.every(F) || !(f[5]! > 0))
        return;
      const src = ev.source,
        fr =
          src && src !== window
            ? [...qFr()].find((i) => i.contentWindow === src)
            : null;
      if (fr === undefined) return;
      ax = [...(f as [number, number, number, number, number, number]), fr];
      last && upd(last, null);
    };

  const symOf = (s: HudModel) => s.an?.symbol?.trim() || "TOKEN",
    upd = (s: HudModel, els: readonly HTMLElement[] | null) => {
      const { an, tk, pos, ep, bs, pp } = s,
        px = s.lpx || tk?.priceUsd || an?.priceUsd || 0,
        solB = pos?.sol ?? (pp?.enabled ? pp.solBalance : 0),
        solP = s.solPriceUsd || 0,
        tokQ = pos?.token ?? 0,
        tokU = tokQ > 0 && px > 0 ? tokQ * px : (pos?.tokenUsd ?? 0),
        tokS = solP > 0 && tokU > 0 ? tokU / solP : 0,
        dPct = ep && px > 0 ? (px / ep - 1) * 100 : (tk?.pnlPct ?? 0),
        hasP = tokQ > 0 || bs > 0,
        inv = M.max(bs, 0),
        cur = tokS > 0 ? tokS : M.max(0, inv * (1 + dPct / 100)),
        net = hasP ? cur - inv : 0,
        pPct = hasP && inv > 0 ? (net / inv) * 100 : hasP ? dPct : 0,
        sym = symOf(s),
        flat = !hasP || (A(net) < 1e-6 && A(pPct) < 0.05),
        up = net >= 0,
        sgn = (v: number) => `${v >= 0 ? "+" : ""}${fx(v, 1)}%`;
      if (els) {
        [
          usd(px),
          sgn(dPct),
          tokQ > 0
            ? `${ft(tokQ)} ${sym} (${usd(tokU)})${tokS > 0 ? ` · ≈ ${fS(tokS)} SOL` : ""}`
            : `0 ${sym}`,
          `${fS(cur)} SOL`,
          flat ? "0.00 SOL " : `${up ? "▲ +" : "▼ -"}${fS(A(net))} SOL `,
          flat ? "(0.0%)" : `(${sgn(pPct)})`,
        ].map((t, i) => (els[i]!.textContent = t));
        els[4]!.className = flat ? "fl" : up ? "up" : "dn";
      }
      const r =
        s.vis && !lay.minimized && hasP && ep && ep > 0 && ax
          ? cb.findChart?.()?.getBoundingClientRect()
          : 0;
      ovS.display = "none";
      if (r && r.width >= 150 && r.height >= 120) {
        const [a0, a1, a2, a3, a4, a5, af] = ax!,
          sup =
            an?.marketCapUsd && an.priceUsd ? an.marketCapUsd / an.priceUsd : 0,
          lg = (v: number) => A(M.log(v / a5)),
          dP = lg(ep!),
          dM = sup ? lg(ep! * sup) : 99,
          ml = dM < dP && dM < 3.5 ? sup : dP < 3.5 ? 1 : 0,
          val = ep! * ml,
          eY = ml
            ? (af ? af.getBoundingClientRect().top : 0) +
              a3 -
              r.top +
              a0 +
              a1 * (a2 ? M.log(val) : val)
            : -99;
        if (ml && F(eY) && eY >= -4 && eY <= r.height + 4) {
          const col = flat ? "#9ca3af" : up ? "#ff4d00" : "#ef3b50",
            px0 = (n: number) => `${R(n)}px`,
            ys = `top:${px0(eY)};`;
          ovS.cssText = `display:block;top:${px0(r.top)};left:${px0(r.left)};width:${px0(r.width)};height:${px0(r.height)}`;
          ovLn.style.cssText = `${ys}border-top-color:${col}`;
          ovPg.style.cssText = `${ys}background:${col};right:${a4 <= 180 ? R(a4) + 6 : 8}px`;
          ovPg.textContent = `ENTRY ${usd(val)} · ${sgn(pPct)}`;
        }
      }
      return [solB, hasP, inv] as const;
    };

  const cl = (v: number, mx: number) => M.min(M.max(8, mx), M.max(8, v)),
    pos = () => {
      const iw = innerWidth || 1280,
        ih = innerHeight || 720,
        mn = lay.minimized,
        w = mn ? wrap.offsetWidth || 180 : lay.width,
        ht = wrap.offsetHeight || (mn ? 36 : 330);
      if (x < 0) {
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
    unm = () => {
      svL({ minimized: false });
      cb.col(false);
    },
    onMv = (e: PointerEvent) => {
      if (!rz && !dg) return;
      if (!e.buttons) return onUp();
      if (rz) {
        const nw = clampHudWidth(rz[1] + e.clientX - rz[0]);
        if (nw !== lay.width) {
          lay = { ...lay, width: nw };
          const c = wrap.firstElementChild as HTMLElement | null;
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
      x = dg![2] + dx;
      y = dg![3] + dy;
      raf ||= requestAnimationFrame(() => {
        raf = 0;
        pos();
      });
    },
    dEv = (on: boolean) =>
      onEv(on, [
        ["pointermove", onMv as EventListener],
        ["pointerup", onUp],
        ["pointercancel", onUp],
        ["blur", onUp],
      ]),
    onUp = () => {
      const wasC = dg && !dg[4] && dg[5];
      if (!rz && !dg) return;
      rz = dg = null;
      wrap.className = "w";
      dEv(false);
      pos();
      svL({ x: R(x), y: R(y), width: lay.width });
      pend && draw(pend);
      wasC && unm();
    },
    bindP = (
      el: HTMLElement,
      fn: (e: PointerEvent) => boolean,
      cls: string,
    ) => {
      el.onpointerdown = (e) => {
        if (lay.pinned || e.button || !fn(e)) return;
        e.preventDefault();
        wrap.className = cls;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
        dEv(true);
      };
    },
    bindD = (el: HTMLElement, isC = false) =>
      bindP(
        el,
        (e) => {
          if ((e.target as HTMLElement | null)?.closest("button,input"))
            return false;
          dg = [e.clientX, e.clientY, x, y, 0, isC];
          return true;
        },
        "w dg",
      ),
    go = (m: "m" | "s" | "p", s: HudModel) => {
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
      }
      md = m;
      draw(s, true);
    },
    wChip = (s: HudModel) => {
      const { publicKey: pk, unlocked, exists } = s.ws;
      return bt(
        "wc",
        [
          sp(
            unlocked && pk
              ? `${pk.slice(0, 4)}...${pk.slice(-4)}`
              : exists
                ? "Locked"
                : "No Wallet",
          ),
          ic("cp", 13),
        ],
        () => pk && cb.cp(),
        "Copy wallet",
        !pk,
      );
    },
    hdr = (l: readonly C[], r: readonly C[]) => {
      const e = d(`h${lay.pinned ? " p" : ""}`, [
        d("f", [grI(), ...l]),
        d("f", r),
      ]);
      bindD(e);
      return e;
    };

  const draw = (s: HudModel, force = false) => {
    if (s.m !== axM) {
      axM = s.m;
      ax = null;
      pingAx();
    }
    last = s;
    if ((dg || rz || (!force && md !== "m")) && s.vis && !s.ex) {
      pend = s;
      if (md !== "m") upd(s, null);
      return;
    }
    pend = null;
    liveEls = null;
    st0.display = s.vis ? "block" : "none";
    if (!s.vis) {
      ovS.display = "none";
      return wrap.replaceChildren();
    }

    lay = {
      ...s.lay,
      width: clampHudWidth(s.lay.width),
      minimized: s.col || s.lay.minimized,
    };
    if (x < 0 && lay.x !== null && lay.y !== null) {
      x = lay.x;
      y = lay.y;
    }

    const { cfg, pp, by, to, ex } = s,
      { pinned: pin, minimized: mn, width: w } = lay,
      sym = symOf(s),
      pm = pp?.enabled ? sp("PAPER", "pm") : null;

    if (mn) {
      const cp = d(`cp${pin ? " p" : ""}`, [
        grI(),
        dt(),
        sp("VELTI HUD", "t"),
        pm,
        s.m ? sp(sym, "mu") : null,
        bt("co", "Open", unm),
      ]);
      bindD(cp, true);
      wrap.replaceChildren(cp);
      ovS.display = "none";
      return pos();
    }

    const dis = !s.m || by !== null,
      kids: C[] = [],
      ib = (
        k: keyof typeof IC,
        fn: () => void,
        al: string,
        on?: boolean,
        sz = 15,
      ) => bt(on ? "ib on" : "ib", ic(k, sz), fn, al),
      clsB = ib("x", cb.cls, "Close HUD"),
      bkB = ib("bk", () => go("m", s), "Back"),
      geB = (on?: boolean) =>
        ib("ge", () => go(on ? "m" : "s", s), "HUD Settings", on, 16),
      peB = (on?: boolean) =>
        ib("pe", () => go(on ? "m" : "p", s), "Presets", on),
      ftB = (l1: string, f1: () => void, l2: string, f2: () => void) =>
        d("ft g2", [bt("bs", l1, f1), bt("bp", l2, f2)]),
      sw = (l: string, on: boolean, fn: () => void, al = l, c = "tc") =>
        d(c, [
          sp(l, "tl"),
          bt("sw", h("span", "sk"), fn, al, false, {
            role: "switch",
            "aria-checked": `${on}`,
          }),
        ]);

    if (ex) {
      kids.push(
        d("al", [
          sp(
            `Auto-Exit ${cap(s.xe?.status ?? "failed")} (${ex.reason} -${fx(A(ex.dumpPct), 1)}%)`,
          ),
          bt("co", "Exit 100%", () => cb.trd("sell", 100), "", dis),
        ]),
      );
    }

    if (md === "s") {
      const st = (p: Partial<HudTradeSettings>) => {
          cD = { ...cD, ...p };
          draw(s, true);
        },
        sv = (n: HudTradeSettings, b?: number) => {
          cb.saveCfg?.(n);
          b ? go("m", { ...s, cfg: n }) : draw({ ...s, cfg: n }, true);
        },
        rw = (l: string, k: C, x = "") => d(`rw${x}`, [sp(l, "sn"), k]),
        seg = <T extends string | number>(
          opts: readonly T[],
          cur: T | null,
          fn: (v: T) => void,
          fmt: (v: T) => string = (v) => cap(`${v}`),
          cls = "",
        ) =>
          d(
            "seg",
            opts.map((id) =>
              bt(`sg${cls}${cur === id ? " on" : ""}`, fmt(id), () => fn(id)),
            ),
          ),
        sk = <K extends "priorityFee" | "gas">(
          k: K,
          opts: readonly HudTradeSettings[K][],
        ) => seg(opts, cD[k], (v) => st({ [k]: v })),
        ci = ip({ placeholder: "Custom %" }, `cs${cS ? " on" : ""}`);
      ci.value = cS;
      ci.oninput = () => {
        const v = ci.value,
          tr = v.trim(),
          n = +v,
          ok = F(n) && n >= 0.1 && n <= 50;
        cS = v;
        cE = !tr || ok ? null : "0.1%-50%";
        if (ok) cD = { ...cD, slippagePct: R(n * 100) / 100 };
        ci.classList.toggle("on", !!tr && ok);
      };
      kids.push(
        hdr([bkB, sp("HUD SETTINGS", "t")], [geB(true), clsB]),
        d("sbd", [
          rw(
            "Slippage",
            d("f6", [
              seg(
                SLIPS,
                cS ? null : cD.slippagePct,
                (v) => {
                  cS = "";
                  cE = null;
                  st({ slippagePct: v });
                },
                (v) => `${fn0(v)}%`,
                " pct",
              ),
              ci,
            ]),
          ),
          rw("Priority Fee", sk("priorityFee", ["fast", "turbo", "ultra"])),
          rw("Gas", sk("gas", ["low", "fast", "max"]), " l"),
        ]),
        d(
          "tg g3",
          (
            [
              ["MEV Protect", "mevProtect"],
              ["Auto-Retry", "autoRetry"],
              ["Instant Sell", "instantSell"],
            ] as const
          ).map(([l, k]) => sw(l, cD[k], () => st({ [k]: !cD[k] }))),
        ),
        cE && d("er", cE),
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
            sv(cD);
          },
          "Save Settings",
          () => (cE ? draw(s, true) : sv(cD, 1)),
        ),
      );
    } else if (md === "p") {
      const rows = [
        ["Buy", "SOL", "mu", bD, 1e-4, 1e3],
        ["Sell", "%", "pct", sD, 1, 100],
      ] as const;
      kids.push(
        hdr(
          [bkB, sp("EDIT PRESETS", "t"), dt()],
          [wChip(s), geB(), peB(true), clsB],
        ),
        d(
          "pb",
          rows.map(([l, u, uc, arr, lo, hi]) => {
            const pc = u === "%";
            return d("", [
              d("sh", d("f6", [sp(l, "lb"), sp(u, uc)])),
              d(
                "g4",
                [0, 1, 2, 3].map((i) => {
                  const inp = ip({
                    "aria-label": `${l} preset ${i + 1} ${pc ? "percent" : u}`,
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
                  return d("sl", [inp, sp(u, pc ? "u pct" : "u")]);
                }),
              ),
            ]);
          }),
        ),
        pE && d("er", pE),
        ftB(
          "Cancel",
          () => {
            pE = null;
            go("m", s);
          },
          "Save Presets",
          () => {
            const [bn, sn] = rows.map(([, , , a, lo, hi]) => {
              const n = a.map((v) => +v.trim());
              return n.some((x) => !F(x) || x < lo || x > hi)
                ? null
                : (n as unknown as readonly [number, number, number, number]);
            });
            pE = !bn ? "Buy > 0" : !sn ? "between 1% and 100%" : null;
            if (pE) return draw(s, true);
            const nc: HudTradeSettings = {
              ...cfg,
              buyPresets: bn!,
              sellPresets: sn!,
            };
            cb.saveCfg?.(nc);
            go("m", { ...s, cfg: nc });
          },
        ),
      );
    } else {
      liveEls = [
        sp("", "px"),
        sp("", "px pct"),
        sp(""),
        d("pv"),
        sp(""),
        sp("", "pct"),
      ];
      const [pxEl, dpEl, psEl, cuEl, nvEl, npEl] = liveEls,
        on = (b: boolean) => (b ? "On" : "Off"),
        ar = cfg.antiRugEnabled,
        sec = (
          c0: string,
          l: string,
          ex: C,
          srL: string,
          srV: C,
          btns: readonly C[],
          ml: C | readonly C[],
        ) =>
          d(c0, [
            d("sh", [
              d("f6", [
                sp(l, "lb"),
                bt("eb", ic("pe", 13), () => go("p", s), `Edit ${l} Presets`),
                ex,
              ]),
              d("sr", [srL, h("b", "", srV)]),
            ]),
            d("g4", btns),
            bt("ml", ml, () => go("s", s), "HUD Settings"),
          ]);
      const [solB, hasP, inv] = upd(s, liveEls);

      kids.push(
        hdr(
          [
            sp("VELTI HUD", "t"),
            pm,
            bt(
              `ib${pin ? " po" : ""}`,
              ic("pi", 14),
              () => {
                svL({ pinned: !pin });
                draw({ ...s, lay }, true);
              },
              "Pin HUD",
              false,
              { "aria-pressed": `${pin}` },
            ),
            dt(),
          ],
          [wChip(s), geB(), peB(), clsB],
        ),
        d("tr", [
          d("tp", [d("av", sym[0]!.toUpperCase()), sp(sym, "sy"), pxEl, dpEl]),
          d("sb", [ic("so", 15, 12), sp(`${fS(solB)} SOL`)]),
        ]),
        sec(
          "sc",
          "Buy",
          sp("SOL", "mu"),
          "SOL Bal: ",
          fS(solB),
          cfg.buyPresets.map((v) => {
            const t = fn0(v);
            return bt(
              "tb",
              by === `buy-${v}` ? "..." : [sp(t), sp("SOL", "u")],
              () => cb.trd("buy", v),
              `Buy ${t} SOL`,
              dis,
            );
          }),
          [
            "Slippage: ",
            sp(`${fn0(cfg.slippagePct)}%`, "pct"),
            ` · Priority: ${cap(cfg.priorityFee)} · MEV Protect: ${on(cfg.mevProtect)}`,
          ],
        ),
        sec(
          "sc s2",
          "Sell",
          null,
          "Position: ",
          psEl,
          cfg.sellPresets.map((v, i) => {
            const t = fn0(v);
            return bt(
              i === 3 ? "bp pct" : "tb pct",
              by === `sell-${v}` ? "..." : `${t}%`,
              () => cb.trd("sell", v),
              `Sell ${t}%`,
              dis,
            );
          }),
          `Auto-Retry: ${on(cfg.autoRetry)} · Instant Sell: ${on(cfg.instantSell)} · Gas: ${cap(cfg.gas)}`,
        ),
        to
          ? d(`to${to.k === "e" ? " e" : ""}`, [
              d("", [h("b", "", to.t), sp(to.d)]),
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
        d(
          "pw",
          d(
            "pn",
            (
              [
                ["INVESTED", d("pv", `${fS(inv)} SOL`)],
                ["CURRENT", cuEl],
                ["NET P&L (SOL)", d("pv", [nvEl, npEl])],
              ] as const
            ).map(([k, v]) => d("pc", [d("pk", k), v])),
          ),
        ),
      );
    }

    const rzg = d(`rz${pin ? " p" : ""}`, ic("rz", 10), {
      "data-testid": "hud-resize-grip",
    });
    bindP(
      rzg,
      (e) => {
        e.stopPropagation();
        rz = [e.clientX, lay.width];
        return true;
      },
      "w rz0",
    );
    kids.push(rzg);

    const card = d(`velti-hud${w <= 375 ? " nw" : ""}`, kids, {
      id: "velti-hud-container",
      "data-view": md,
    });
    card.style.width = `${w}px`;
    wrap.replaceChildren(card);
    pos();
    if (md !== "m") upd(s, null);
  };

  const onReflow = () => {
      pos();
      last && upd(last, null);
    },
    ev = (on: boolean) =>
      onEv(on, [
        ["resize", onReflow],
        ["scroll", onReflow, true],
        ["message", onAx as EventListener],
      ]);
  ev(true);
  pingAx();
  return {
    render: draw,
    patchLive(s: HudModel) {
      last = s;
      if (md !== "m" || !liveEls || lay.minimized || !s.vis || dg || rz)
        return draw(s);
      upd(s, liveEls);
    },
    applyLayout(n: HudLayoutState) {
      x = -1;
      if (!n.minimized) md = "m";
      last && draw({ ...last, lay: n, col: n.minimized }, true);
    },
    destroy() {
      raf && cancelAnimationFrame(raf);
      onUp();
      ev(false);
      ov.remove();
      wrap.remove();
    },
  };
}
