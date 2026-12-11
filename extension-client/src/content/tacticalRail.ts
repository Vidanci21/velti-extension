import type { TradingTerminalAdapter } from "../adapters/types";
import { dragEv, usd } from "./hudView";

export interface TacticalRailState {
  readonly v: boolean;
  readonly m?: string | null;
  readonly ep: number;
  readonly cp: number;
  readonly mc?: number;
  readonly tp: number;
  readonly sl: number;
  readonly slU: number | null;
  readonly live?: boolean;
}
export interface TacticalLevelPatch {
  readonly takeProfitPct?: number;
  readonly trailingStopPct?: number;
  readonly stopLossPriceUsd?: number;
}
export interface TacticalRailCallbacks {
  readonly prev: (patch: TacticalLevelPatch) => void;
  readonly comm: (patch: TacticalLevelPatch) => void;
  readonly bnd?: () => void;
}
export interface TacticalRailController {
  update(state: TacticalRailState): void;
  hasChartBounds(): boolean;
  destroy(): void;
}
type Ax = [
  number,
  number,
  boolean,
  number,
  number,
  number,
  HTMLIFrameElement | null,
];

const M = Math,
  R = M.round,
  F = Number.isFinite,
  isA = Array.isArray,
  gr = (e: Element | null | undefined) => e?.getBoundingClientRect(),
  cl = (v: number, a: number, b: number) => M.min(b, M.max(a, v)),
  okR = (r: DOMRect | null | undefined): r is DOMRect =>
    Boolean(
      r && r.width >= 120 && r.height >= 120 && r.bottom > 0 && r.right > 0,
    );

const fitAx = (t: [number, number][]) => {
  const [y0, v0] = t[0]!,
    [y1, v1] = t.at(-1)!,
    [ym, vm] = t[t.length >> 1]!,
    dy = y1 - y0;
  if (!(dy > 10) || !(v0 > v1)) return null;
  const bl = dy / (v1 - v0),
    al = y0 - bl * v0,
    bg = dy / M.log(v1 / v0),
    ag = y0 - bg * M.log(v0),
    el = M.abs(al + bl * vm - ym),
    eg = M.abs(ag + bg * M.log(vm) - ym),
    g = eg < el;
  return (g ? eg : el) <= 12 ? ([g ? ag : al, g ? bg : bl, g] as const) : null;
};

export function createTacticalRail(
  sr: ShadowRoot,
  ad: TradingTerminalAdapter,
  cb: TacticalRailCallbacks,
): TacticalRailController {
  const dc = document,
    ce = (t: string) => dc.createElement(t),
    el = (t: string, c: string) => Object.assign(ce(t), { className: c }),
    root = el("div", "rl");
  root.style.display = "none";

  const mk = (
    c: string,
    l: string,
    r: "entry" | "tp" | "stop" | "live",
    s?: boolean,
  ) => {
    const w = el("div", `rv ${c}`),
      dg = r === "tp" || r === "stop",
      hd = el(dg ? "button" : "div", `rh m${dg ? " rd" : ""}`),
      lb = Object.assign(ce("span"), { textContent: l }),
      vl = ce("span");
    hd.setAttribute("data-rail-handle", r);
    if (dg) (hd as HTMLButtonElement).type = "button";
    hd.append(lb, vl);
    w.append(el("div", s ? "rn rs" : "rn"), hd);
    root.appendChild(w);
    return [w, hd, lb, vl] as const;
  };

  const tp = mk("cg", "TP", "tp"),
    lv = mk("cy", "NOW", "live"),
    en = mk("cc", "ENTRY", "entry", true),
    st = mk("cr", "STOP", "stop");
  sr.appendChild(root);

  let vis = false,
    ep = 0,
    cp = 0,
    mc = 0,
    tpP = 50,
    slP = 15,
    isP = false,
    dead = false,
    had = false,
    mint: string | null = null,
    slU: number | null = null,
    chart: HTMLElement | null = null,
    rect: DOMRect | null = null,
    drag: "tp" | "stop" | null = null,
    pend: TacticalLevelPatch | null = null,
    ax: Ax | null = null,
    raf = 0;

  const ping = () => {
    try {
      const m = { __agAxReq: 1 };
      postMessage(m, "*");
      for (const f of dc.querySelectorAll("iframe"))
        f.contentWindow?.postMessage(m, "*");
    } catch {}
  };
  const dom = () => {
    const e = ep > 0 ? ep : 1e-3,
      t = e * (1 + M.max(1, tpP) / 100),
      l = slU && slU > 0 ? slU : e * (1 - cl(slP, 1, 95) / 100),
      c = cp > 0 ? cp : e;
    return [
      e,
      t,
      l,
      M.max(1e-12, M.min(e * 0.45, l * 0.85, c * 0.9)),
      M.max(e * 1.45, t * 1.15, c * 1.1),
    ] as const;
  };
  const mult = () => {
    const ref = cp > 0 ? cp : ep;
    if (!ax || !(ref > 0)) return 0;
    const dP = M.abs(M.log(ref / ax[5])),
      dM = mc > 0 ? M.abs(M.log(mc / ax[5])) : 99;
    return dM < dP && dM < 3.5 ? mc / ref : dP < 3.5 ? 1 : 0;
  };
  const axT = () => (ax ? (ax[6] ? (gr(ax[6])?.top ?? 0) : 0) + ax[3] : 0),
    hide = () => {
      root.style.display = "none";
    };

  const render = () => {
    if (dead) return;
    if (!ad.findChartContainer || !vis) return hide();
    const f = ad.findChartContainer(dc);
    if (f !== chart) {
      if (chart) ro?.unobserve(chart);
      chart = f;
      if (chart) ro?.observe(chart);
    }
    const r = gr(chart);
    rect = okR(r) ? r : null;
    if (Boolean(rect) !== had) {
      had = Boolean(rect);
      cb.bnd?.();
    }
    if (!rect || ep <= 0) return hide();
    const { top, left, width, height } = rect;
    root.style.cssText = `display:block;top:${R(top)}px;left:${R(left)}px;width:${R(width)}px;height:${R(height)}px`;
    const [e, t, l, mn, mx] = dom(),
      ml = mult(),
      u = M.max(20, height - 28),
      pr = ax && ml && ax[4] <= 180 ? `${R(ax[4]) + 6}px` : "6px";
    const pl = (it: typeof tp, p: number, tx: string, on = true) => {
      if (!on) {
        it[0].style.display = "none";
        return;
      }
      const y =
        ax && ml
          ? axT() -
            top +
            (ax[2]
              ? ax[0] + ax[1] * M.log(M.max(1e-18, p * ml))
              : ax[0] + ax[1] * p * ml)
          : 14 + (1 - cl((p - mn) / (mx - mn), 0, 1)) * u;
      it[0].style.display = y >= -20 && y <= height + 20 ? "block" : "none";
      it[0].style.top = `${R(y)}px`;
      it[1].style.right = pr;
      it[3].textContent = tx;
    };
    en[2].textContent = isP ? "ENTRY" : "REF";
    pl(tp, t, `+${R(tpP)}% ${usd(t)}`);
    pl(en, e, usd(e));
    pl(st, l, `-${R(slP)}% ${usd(l)}`);
    pl(lv, cp, usd(cp), cp > 0 && M.abs(cp - e) / e > 2e-3);
  };

  const onAx = (ev: MessageEvent) => {
    const d = ev.data as {
        __agAx?: unknown;
        r?: number[];
        t?: [number, number][];
      } | null,
      src = ev.source;
    if (
      dead ||
      d?.__agAx !== 1 ||
      !isA(d.r) ||
      d.r.length !== 4 ||
      !d.r.every(F) ||
      !isA(d.t) ||
      d.t.length < 2 ||
      d.t.length > 64 ||
      !d.t.every((p) => isA(p) && F(p[0]) && F(p[1]) && p[1] > 0)
    )
      return;
    const fit = fitAx(d.t);
    if (!fit) return;
    const ext = src && src !== window,
      fr = ext
        ? ([...dc.querySelectorAll("iframe")].find(
            (f) => f.contentWindow === src,
          ) ?? null)
        : null;
    if (ext && !fr) return;
    ax = [
      fit[0],
      fit[1],
      fit[2],
      d.r[0]!,
      d.r[2]!,
      M.sqrt(d.t[0]![1] * d.t.at(-1)![1]),
      fr,
    ];
    render();
  };

  const apply = (p: TacticalLevelPatch) => {
    if (p.takeProfitPct !== undefined) tpP = p.takeProfitPct;
    if (p.trailingStopPct !== undefined) slP = p.trailingStopPct;
    if (p.stopLossPriceUsd !== undefined) slU = p.stopLossPriceUsd;
  };
  const mv = (e: PointerEvent) => {
    if (!drag || !rect) return;
    const [e0, , , mn, mx] = dom(),
      ml = mult(),
      p =
        ax && ml
          ? (ax[2]
              ? M.exp((e.clientY - axT() - ax[0]) / ax[1])
              : (e.clientY - axT() - ax[0]) / ax[1]) / ml
          : mn +
            cl(
              1 - (e.clientY - rect.top - 14) / M.max(20, rect.height - 28),
              0,
              1,
            ) *
              (mx - mn);
    if (!F(p) || p <= 0) return;
    const sl = cl(p, e0 * 0.01, e0 * 0.99),
      patch: TacticalLevelPatch =
        drag === "tp"
          ? { takeProfitPct: cl(R((p / e0 - 1) * 1e3) / 10, 1, 1e4) }
          : {
              trailingStopPct: cl(R((1 - sl / e0) * 1e3) / 10, 1, 99),
              stopLossPriceUsd: sl,
            };
    pend = patch;
    apply(patch);
    cb.prev(patch);
    render();
  };
  const end = () => {
    if (!drag) return;
    const p = pend;
    drag = pend = null;
    dragEv(false, mv, end);
    if (p) cb.comm(p);
  };

  for (const [n, role] of [
    [tp[1], "tp"],
    [st[1], "stop"],
  ] as const) {
    n.onpointerdown = (e) => {
      if (!rect) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        n.setPointerCapture(e.pointerId);
      } catch {}
      drag = role;
      pend = null;
      dragEv(true, mv, end);
    };
    n.onkeydown = (e) => {
      const d = e.key === "ArrowUp" ? 5 : e.key === "ArrowDown" ? -5 : 0;
      if (!d) return;
      e.preventDefault();
      const sp = cl(slP - d, 1, 95),
        patch: TacticalLevelPatch =
          role === "tp"
            ? { takeProfitPct: cl(tpP + d, 5, 1e4) }
            : {
                trailingStopPct: sp,
                stopLossPriceUsd: (ep > 0 ? ep : 1e-3) * (1 - sp / 100),
              };
      apply(patch);
      cb.comm(patch);
      render();
    };
  }

  const ev = (on: boolean) => {
      const f = on ? addEventListener : removeEventListener;
      f("resize", schedR);
      f("scroll", schedR, true);
      f("message", onAx);
    },
    schedR = () => {
      raf ||= dead
        ? 0
        : requestAnimationFrame(() => {
            raf = 0;
            render();
          });
    },
    ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedR) : null;
  ev(true);
  ping();

  return {
    update(n) {
      if (n.m !== undefined && n.m !== mint) {
        mint = n.m;
        ax = null;
        ping();
      }
      vis = n.v;
      ep = n.ep;
      cp = n.cp;
      mc = n.mc ?? 0;
      tpP = n.tp;
      slP = n.sl;
      slU = n.slU;
      isP = Boolean(n.live);
      render();
    },
    hasChartBounds: () => okR(gr(ad.findChartContainer?.(dc))),
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      end();
      ro?.disconnect();
      ev(false);
      root.remove();
    },
  };
}
