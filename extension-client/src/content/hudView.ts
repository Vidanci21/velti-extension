import type {
  GuardAutoExitEvent,
  GuardFireArmedExitEvent,
  GuardPriceTickEvent,
  RiskLevel,
  TokenAnalysisResponse,
  TradingPlatform,
  UserStatsResponse,
} from "../../../shared-contracts/api-types";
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
  hr: boolean;
  an: TokenAnalysisResponse | null;
  ld: boolean;
  ae: string | null;
  re: string | null;
  ws: Pick<
    WalletStatusData,
    "exists" | "unlocked" | "publicKey" | "wsConnected"
  >;
  st: UserStatsResponse | null;
  ar: boolean;
  tr: boolean;
  sl: number;
  tp: number;
  slU: number | null;
  ep: number | null;
  tk: GuardPriceTickEvent | null;
  bs: number;
  pos: HudTokenPosition | null;
  ex: ExitAlertEvent | null;
  xe?: GuardExecution;
  to: HudToast | null;
  by: string | null;
  md: "mock" | "live" | null;
}
export interface HudActions {
  col(v: boolean): void;
  cls(): void;
  cp(): void;
  rf(): void;
  trd(side: "buy" | "sell", v: number): void;
  ar(): void;
  tr(): void;
  lv(p: TacticalLevelPatch): void;
  sim(): void;
  dto(): void;
}
export interface HudViewHandle {
  render(s: HudModel): void;
  destroy(): void;
}

const BUYS = [0.1, 0.25, 0.5, 1],
  PCTS = [25, 50, 100],
  TRAILS = [10, 15, 25],
  M = Math,
  R = M.round,
  RK: Record<RiskLevel, readonly [string, string, string, string]> = {
    LOW: ["g1", "cg", "#3c9", "LOW RISK"],
    MEDIUM: ["y1", "cy", "#fb3", "MEDIUM RISK"],
    HIGH: ["r1", "cr", "#f54", "HIGH RISK"],
  };
type Child = Node | string | false | null | undefined;
const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  kids?: Child | readonly Child[],
  a?: Record<string, string>,
) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (a) for (const k in a) n.setAttribute(k, a[k]!);
  if (kids !== undefined)
    for (const c of Array.isArray(kids) ? kids : [kids]) if (c) n.append(c);
  return n;
};
const d = (
    c?: string,
    k?: Child | readonly Child[],
    a?: Record<string, string>,
  ) => h("div", c, k, a),
  rw = (k: readonly Child[], c = "", a?: Record<string, string>) =>
    d(`r ${c}`, k, a),
  sp = (t: string, c?: string) => h("span", c, t),
  bt = (
    c: string,
    t: string,
    fn: () => void,
    dis?: boolean,
    a?: Record<string, string>,
  ) => {
    const b = h("button", c, t, { type: "button", ...a });
    if (dis) b.disabled = true;
    b.onclick = fn;
    return b;
  },
  sw = (aria: string, on: boolean, fn: () => void) => {
    const b = bt("sw", "", fn, false, {
      role: "switch",
      "aria-label": aria,
      "aria-checked": String(on),
    });
    b.append(h("span", "sk"));
    return b;
  },
  f1 = (v: number) => v.toFixed(1),
  f2 = (v: number) => v.toFixed(2),
  stB = (k: string, v: string, c = "") =>
    d("st", [d("mu", k), d(`m fw ${c}`, v)]),
  sh = (a: string, n = 4) =>
    a.length <= n * 2 + 3 ? a : `${a.slice(0, n)}...${a.slice(-n)}`,
  fmt = (v: number) =>
    v >= 1e6 ? `${f2(v / 1e6)}M` : v >= 1e3 ? `${f1(v / 1e3)}K` : f2(v),
  sgn = (v: number) => (v >= 0 ? "+" : "");
export const usd = (v: number) =>
  !Number.isFinite(v) || v <= 0
    ? "$0.00"
    : v >= 1
      ? `$${fmt(v)}`
      : `$${v.toPrecision(4)}`;
export const ls = (k: string, v?: string) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch {}
  return null;
};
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
  sr.appendChild(h("style", undefined, HUD_STYLES));
  const wrap = d("w"),
    st0 = wrap.style,
    al = (v: string) => ({ "aria-label": v }),
    dt = (bg: string) =>
      h("span", "dt", undefined, { style: `background:${bg}` }),
    cl = (v: number, m: number) => M.min(M.max(8, m), M.max(8, v));
  sr.appendChild(wrap);
  let x = 9e3,
    y = 9e3,
    dg: [number, number, number, number, number, boolean] | null = null,
    raf = 0,
    pend: HudModel | null = null;
  const p0 = (ls("ag_p") ?? "").split(",");
  if (+p0[0]! > 0 && +p0[1]! > 0) [x, y] = [+p0[0]!, +p0[1]!];
  const pos = () => {
      x = cl(x, (innerWidth || 1280) - (wrap.offsetWidth || 336) - 8);
      y = cl(y, (innerHeight || 720) - (wrap.offsetHeight || 42) - 8);
      st0.transform = `translate3d(${R(x)}px,${R(y)}px,0)`;
    },
    mv = (e: PointerEvent) => {
      if (!dg) return;
      if (!e.buttons) return up();
      const dx = e.clientX - dg[0],
        dy = e.clientY - dg[1];
      if (dx * dx + dy * dy > 16) dg[4] = 1;
      x = dg[2] + dx;
      y = dg[3] + dy;
      raf ||= requestAnimationFrame(() => {
        raf = 0;
        pos();
      });
    },
    up = () => {
      if (!dg) return;
      const [, , , , mv0, isP] = dg;
      dg = null;
      wrap.className = "w";
      dragEv(false, mv, up);
      pos();
      ls("ag_p", `${R(x)},${R(y)}`);
      if (pend) {
        const p = pend;
        pend = null;
        draw(p);
      }
      if (isP && !mv0) cb.col(false);
    },
    bind = (el: HTMLElement, isP = false) =>
      (el.onpointerdown = (e) => {
        if (
          e.button ||
          (e.target as HTMLElement | null)?.closest("button,input")
        )
          return;
        e.preventDefault();
        dg = [e.clientX, e.clientY, x, y, 0, isP];
        wrap.className = "w dg";
        try {
          wrap.setPointerCapture(e.pointerId);
        } catch {}
        dragEv(true, mv, up);
      });
  pos();
  addEventListener("resize", pos);

  const draw = (s: HudModel) => {
    if (dg && s.vis && !s.ex) {
      pend = s;
      return;
    }
    pend = null;
    st0.display = s.vis ? "block" : "none";
    if (!s.vis) return wrap.replaceChildren();
    const {
        lb,
        m,
        col,
        hr,
        an,
        ld,
        ae,
        re,
        ws,
        st,
        ar,
        tr,
        sl,
        tp,
        slU,
        ep,
        tk,
        bs,
        pos: vp,
        ex,
        xe,
        to,
        by: busy,
        md,
      } = s,
      armed = ar || tr,
      dump = Boolean(ex),
      gs = dump ? "DUMP" : armed ? "ARMED" : "OFF",
      noPos = vp !== null && vp.token <= 0 && bs <= 0 && ep === null,
      [rC, rT, rCol, rL] = RK[an?.riskLevel ?? "LOW"];

    if (col) {
      const pill = d(`p${dump ? " dm" : ""}`, [
        rw(
          [
            dt(dump ? "#f54" : armed ? "#3c9" : an ? rCol : "#4cf"),
            sp(an?.symbol ?? "Velti", "tr fw"),
            an
              ? sp(
                  `${an.riskLevel} ${an.bundleSharePct.toFixed(0)}%`,
                  `bg m ${rC}`,
                )
              : sp("SOL", "bg c1"),
            tk && !noPos
              ? sp(
                  `${sgn(tk.pnlPct)}${f1(tk.pnlPct)}%`,
                  `m fw ${tk.pnlPct >= 0 ? "cg" : "cr"}`,
                )
              : null,
          ],
          "tr",
        ),
        bt("b", "Open", () => cb.col(false)),
      ]);
      bind(pill, true);
      wrap.replaceChildren(pill);
      pos();
      return;
    }

    const body: Child[] = [];
    if (!m) body.push(d("c mu tc", `Open ${lb} token.`));
    else {
      const cpB = bt("b", "Copy", () => {
          cb.cp();
          cpB.textContent = "✓";
        }),
        sc: Child[] = [
          rw([
            d("tr", [
              rw([sp(an?.symbol ?? "SOL", "fw"), sp(an?.name ?? "", "mu tr")]),
              d("m mu", sh(m, 6)),
            ]),
            rw([
              an ? sp(rL, `bg ${rC}`) : null,
              cpB,
              bt("b cc", ld ? "..." : "↻", cb.rf, ld),
            ]),
          ]),
        ];
      if (ae) sc.push(d("mt cr", ae));
      else if (ld && !an) sc.push(d("mu mt", "Scanning..."));
      else if (an) {
        const bnd = an.bundleSharePct,
          dev = tk?.devHoldingPct ?? M.min(28, bnd * 0.45),
          t10 = M.min(98, M.max(bnd + dev, bnd * 1.45 + 12));
        sc.push(
          d("bt", [
            d("bf", undefined, {
              style: `width:${M.min(100, M.max(rC === "r1" ? 85 : 4, bnd))}%;background:${rCol}`,
            }),
          ]),
          d("g3", [
            stB("BND", `${f1(bnd)}%`, rT),
            stB("DEV", `${f1(dev)}%`),
            stB("TOP10", `${f1(t10)}%`),
          ]),
          rw(
            [
              sp(
                `Liq ${usd(an.liquidityUsd)} • ${an.bundledWalletsCount}w`,
                "m",
              ),
              sp(an.cached ? "Synced" : "Live", "m"),
            ],
            "mu mt",
          ),
          re ? d("mt cy", re) : null,
        );
      }
      body.push(d("c", sc));
    }

    const bps = st?.currentTier.bps,
      dis = !m || busy !== null,
      bl = (k: string, t: string) => (busy === k ? "..." : t);
    body.push(
      d("c", [
        rw(
          [
            sp(
              bps !== undefined
                ? `Fee ${f2(bps / 100)}% (${bps} bps)`
                : `${lb} Trade`,
              "m",
            ),
            sp(`Saved $${f2(st?.totalSavedUsd ?? 0)}`, "m fw cg"),
          ],
          "mu",
        ),
        ws.unlocked && vp
          ? rw(
              [
                sp(
                  `Vault ${vp.sol.toFixed(3)} SOL`,
                  `m fw ${vp.sol > 0 ? "cg" : "cy"}`,
                ),
                sp(
                  vp.token > 0
                    ? `Pos ${fmt(vp.token)} (${usd(vp.tokenUsd)})`
                    : "Pos 0",
                  `m ${vp.token > 0 ? "cc" : "mu"}`,
                ),
              ],
              "mu mt",
            )
          : null,
        d(
          "g4 mt",
          BUYS.map((v) =>
            bt(
              "bc m",
              bl(`buy-${v}`, `Buy ${v} SOL`),
              () => cb.trd("buy", v),
              dis,
            ),
          ),
        ),
        d("g4 mt", [
          ...PCTS.map((p) =>
            bt(
              "bs m",
              bl(`sell-${p}`, `${p}%`),
              () => cb.trd("sell", p),
              dis,
              al(`Sell ${p}%`),
            ),
          ),
          bt(
            "bx",
            bl("sell-100", "⚡ Exit"),
            () => cb.trd("sell", 100),
            dis,
            al("Exit 100%"),
          ),
        ]),
      ]),
    );

    const gk: Child[] = [
      rw([
        d(undefined, [d("fw", "Anti-Rug Guard"), d("mu", ">15% dump exit")]),
        sw("Anti-Rug Guard", ar, cb.ar),
      ]),
      rw(
        [
          d(undefined, [
            d("fw", "Trailing Stop & TP"),
            d("cs", [
              ...TRAILS.map((p) =>
                bt(`ch m${sl === p ? " r1" : ""}`, `-${p}%`, () =>
                  cb.lv({ trailingStopPct: p }),
                ),
              ),
              ...PCTS.map((p) =>
                bt(`ch m${tp === p ? " g1" : ""}`, `+${p}%`, () =>
                  cb.lv({ takeProfitPct: p }),
                ),
              ),
            ]),
          ]),
          sw("Trailing Stop", tr, cb.tr),
        ],
        "sep",
      ),
    ];

    const ref = ep ?? an?.priceUsd ?? tk?.priceUsd ?? 0,
      tpU = ref > 0 ? ref * (1 + tp / 100) : 0,
      slP = slU && slU > 0 ? slU : ref > 0 ? ref * (1 - sl / 100) : 0;
    if (m)
      gk.push(
        d("g3 mt", [
          stB(
            ep || (vp && vp.token > 0) ? "ENTRY" : "REF ~",
            ref > 0 ? usd(ref) : "—",
            "cc",
          ),
          stB(`TP +${R(tp)}%`, tpU > 0 ? usd(tpU) : "—", "cg"),
          stB(`STOP -${R(sl)}%`, slP > 0 ? usd(slP) : "—", "cr"),
        ]),
      );

    if (!hr) {
      const inp = (
        a: string,
        v: number,
        mx: number,
        fn: (n: number) => void,
      ) => {
        const i = h("input", "in m", undefined, {
          type: "number",
          min: "1",
          max: `${mx}`,
          "aria-label": a,
        });
        i.value = `${R(v)}`;
        i.onchange = () => {
          const n = +i.value;
          if (n >= 1 && n <= mx) fn(n);
        };
        return i;
      };
      gk.push(
        rw(
          [
            sp("Levels", "m"),
            rw([
              sp("TP%"),
              inp("Inline TP %", tp, 1e4, (n) => cb.lv({ takeProfitPct: n })),
              sp("SL%"),
              inp("Inline Stop %", sl, 95, (n) =>
                cb.lv({
                  trailingStopPct: n,
                  ...(ref > 0 ? { stopLossPriceUsd: ref * (1 - n / 100) } : {}),
                }),
              ),
            ]),
          ],
          "mu sep",
          { "data-testid": "inline-level-fallback" },
        ),
      );
    }
    if (tk) {
      const ps = (M.max(bs, 0) * tk.pnlPct) / 100,
        pc = `${sgn(tk.pnlPct)}${f1(tk.pnlPct)}%`;
      gk.push(
        rw(
          [
            sp(usd(tk.priceUsd)),
            noPos
              ? sp(`Watch ${pc} (0 pos)`, "mu")
              : sp(
                  `PnL ${pc} (${sgn(ps)}${ps.toFixed(3)} SOL)`,
                  `fw ${tk.pnlPct >= 0 ? "cg" : "cr"}`,
                ),
            sp(`Dev ${f1(tk.devHoldingPct)}%`),
          ],
          "m mu sep",
        ),
      );
    }
    if (m && md === "mock")
      gk.push(
        bt(
          "b mt cy w1",
          busy === "sim" ? "..." : "Test Rug Alert (WS Auto-Exit)",
          cb.sim,
          busy !== null || !ws.unlocked || !armed,
        ),
      );
    body.push(d("c", gk));

    if (to)
      body.push(
        d(`to ${to.k === "s" ? "g1" : to.k === "e" ? "r1" : "c1"}`, [
          rw([sp(to.t, "fw"), bt("b", "✕", cb.dto)]),
          d("mu", to.d),
        ]),
      );

    const hd = d("hd", [
      rw([
        d("em", "AG"),
        d(undefined, [
          rw([sp("Velti", "fw"), sp(lb, "bg c1")]),
          rw(
            [
              dt(ws.wsConnected ? "#3c9" : "#fb3"),
              sp(
                ws.unlocked && ws.publicKey
                  ? sh(ws.publicKey)
                  : ws.exists
                    ? "Locked"
                    : "No Wallet",
                "m",
              ),
            ],
            "mu j",
          ),
        ]),
      ]),
      rw([
        sp(gs, `bg m ${gs === "DUMP" ? "r1" : gs === "ARMED" ? "g1" : ""}`),
        bt("b", "—", () => cb.col(true)),
        bt("b", "✕", cb.cls, false, al("Close HUD")),
      ]),
    ]);
    bind(hd);

    const dk: Child[] = [];
    if (ex) {
      const es =
        xe?.status === "signed"
          ? "Signed"
          : xe?.status === "locked"
            ? "Locked"
            : "Failed";
      dk.push(
        d("al", [
          rw([
            sp(`DUMP −${f1(M.abs(ex.dumpPct))}%`, "fw"),
            sp(new Date(ex.timestamp).toLocaleTimeString(), "m"),
          ]),
          d(
            undefined,
            `${ex.type} • ${ex.reason} • ${es} ${ex.type === "FIRE_ARMED_EXIT" ? 100 : ex.sellPct}%`,
          ),
          bt(
            "bx",
            busy === "sell-100" ? "..." : "⚡ Exit 100%",
            () => cb.trd("sell", 100),
            dis,
          ),
        ]),
      );
    }
    dk.push(hd, d("bd", body));
    wrap.replaceChildren(
      d(`d${dump ? " dm" : ""}`, dk, { id: "axiom-guard-hud-container" }),
    );
    pos();
  };

  return {
    render: draw,
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      up();
      removeEventListener("resize", pos);
      wrap.remove();
    },
  };
}
