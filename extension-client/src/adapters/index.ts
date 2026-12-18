import type { TradingPlatform } from "../../../shared-contracts/api-types";
import { extractMintFromDom, validMint } from "./solanaMint";
import type { TradingTerminalAdapter } from "./types";

const BASE =
    "[data-testid=chart-container],[data-chart-container],[id*=tv_chart_container],.tv-lightweight-charts,[class*=chart-container],iframe[src*=tradingview]",
  gr = (e: Element) => e.getBoundingClientRect(),
  vis = (r: DOMRect, w: number, h: number) =>
    r.width >= w && r.height >= h && r.bottom > 0 && r.right > 0,
  findChart = (doc: Document, ex = ""): HTMLElement | null => {
    const q = (s: string) => doc.querySelectorAll<HTMLElement>(s);
    let fb: HTMLElement | null = null,
      best: HTMLElement | null = null,
      area = 0;
    for (const h of q(ex ? `${BASE},[class*=${ex}]` : BASE)) {
      fb ??= h;
      if (vis(gr(h), 180, 140)) return h;
    }
    for (const h of q("iframe,canvas")) {
      const r = gr(h),
        a = r.width * r.height;
      if (vis(r, 220, 150) && a > area) {
        area = a;
        best = h;
      }
    }
    return best ?? fb;
  },
  isSol = (v: string) => /^(sol(ana)?|1399811149)$/i.test(v),
  NON_TOK =
    /^(pulse|new-pair|address|profile|trending|discover|portfolio|leaderboard|trackers|wallet)$/,
  RAW =
    "axiom|Axiom|1|axiom.trade|meme,token,t|token|1|ChartContainer;gmgn|GMGN|1|gmgn.ai|sol/token||0|kline;fomo|Fomo|1|fomo.family,app.fomo.family|token,trade|mint|0|chartWrapper;terminal|Terminal|1|terminal.trade|trade,token,solana||0|chart-panel;padre|Padre|0|trade.padre.gg|trade/solana,token|token|1|tv-chart;photon|Photon|0|photon-sol.tinyastro.io|(?:en/)?(?:lp,token)||1|;bullx|BullX Neo|0|neo.bullx.io||address|0|;dexscreener|DexScreener|0|dexscreener.com|solana||1|;pumpfun|Pump.fun|0|pump.fun|coin||0|";

export const ALL_ADAPTERS: readonly TradingTerminalAdapter[] = RAW.split(
  ";",
).map((row) => {
  const [id, label, pri, hs, ps, pm, df, ex] = row.split("|") as [
      TradingPlatform,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ],
    hosts = hs.split(","),
    re = ps
      ? new RegExp(
          id === "pumpfun"
            ? "^/(?:coin/)?([^/?#]+)"
            : `/(?:${ps.replaceAll(",", "|")})/([^/?#]+)`,
        )
      : null,
    domFirst = df === "1",
    sub = pri === "1" && id !== "fomo",
    matchesHost = (h: string) =>
      hosts.some((x) => h === x || (sub && h.endsWith(`.${x}`))),
    fromUrl = (u: URL) =>
      (pm && validMint(u.searchParams.get(pm), domFirst)) ||
      (re &&
        validMint(u.pathname.match(re)?.[1]?.split("_").at(-1), domFirst)) ||
      null,
    extractMint = (u: URL, d: Document) =>
      domFirst
        ? (extractMintFromDom(d, true) ?? fromUrl(u))
        : (fromUrl(u) ?? extractMintFromDom(d));
  return {
    id,
    label,
    tier: pri === "1" ? "priority" : "coverage",
    hosts,
    matchesHost,
    extractMint,
    extractTarget: (u, d) => {
      if (!matchesHost(u.hostname) || u.protocol !== "https:") return null;
      const seg = u.pathname.toLowerCase().split("/").filter(Boolean),
        cp = u.searchParams.get("chain") ?? u.searchParams.get("chainId"),
        dx = id === "dexscreener";
      if (
        (cp !== null && !isSol(cp)) ||
        ((dx || id === "gmgn") && !isSol(seg[0] ?? "")) ||
        (dx && seg.length < 2) ||
        (id === "padre" && seg[0] === "trade" && seg[1] !== "solana") ||
        seg.some((x) => NON_TOK.test(x))
      )
        return null;
      const address = extractMint(u, d);
      return address ? { address, chain: "solana" } : null;
    },
    getMountPoint: (d) => d.querySelector("main") ?? d.body,
    findChartContainer: (d) => findChart(d, ex),
  };
});

export const resolveAdapter = (
  url: string | URL,
): TradingTerminalAdapter | null => {
  try {
    const h = (typeof url === "string" ? new URL(url) : url).hostname;
    return ALL_ADAPTERS.find((a) => a.matchesHost(h)) ?? null;
  } catch {
    return null;
  }
};
