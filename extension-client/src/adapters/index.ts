import type { TradingPlatform } from "../../../shared-contracts/api-types";
import { extractMintFromDom, validMint } from "./solanaMint";
import type { TradingTerminalAdapter } from "./types";

const BASE =
  '[data-testid="chart-container"],[data-chart-container],[id*="tv_chart_container"],.tv-lightweight-charts,[class*="chart-container"],iframe[src*="tradingview"]';
const EX: Partial<Record<TradingPlatform, string>> = {
  axiom: "ChartContainer",
  gmgn: "kline",
  fomo: "chartWrapper",
  terminal: "chart-panel",
  padre: "tv-chart",
};
const vis = (r: DOMRect, w: number, h: number) =>
  r.width >= w && r.height >= h && r.bottom > 0 && r.right > 0;
const findChart = (doc: Document, ex = ""): HTMLElement | null => {
  let fb: HTMLElement | null = null,
    best: HTMLElement | null = null,
    area = 0;
  for (const h of doc.querySelectorAll<HTMLElement>(
    ex ? `${BASE},[class*="${ex}"]` : BASE,
  )) {
    fb ??= h;
    if (vis(h.getBoundingClientRect(), 180, 140)) return h;
  }
  for (const h of doc.querySelectorAll<HTMLElement>("iframe,canvas")) {
    const r = h.getBoundingClientRect(),
      a = r.width * r.height;
    if (vis(r, 220, 150) && a > area) {
      area = a;
      best = h;
    }
  }
  return best ?? fb;
};
const isSol = (v: string) =>
  v === "sol" || v === "solana" || v === "1399811149";
const SPECS: readonly [
  TradingPlatform,
  string,
  number,
  string,
  string,
  string,
  number,
][] = [
  ["axiom", "Axiom", 1, "axiom.trade", "meme|token|t", "token", 0],
  ["gmgn", "GMGN", 1, "gmgn.ai", "sol/token", "", 0],
  ["fomo", "Fomo", 1, "fomo.family,app.fomo.family", "token|trade", "mint", 0],
  ["terminal", "Terminal", 1, "terminal.trade", "trade|token|solana", "", 0],
  ["padre", "Padre", 0, "trade.padre.gg", "trade/solana|token", "token", 1],
  [
    "photon",
    "Photon",
    0,
    "photon-sol.tinyastro.io",
    "(?:en/)?(?:lp|token)",
    "",
    0,
  ],
  ["bullx", "BullX Neo", 0, "neo.bullx.io", "", "address", 0],
  ["dexscreener", "DexScreener", 0, "dexscreener.com", "solana", "", 1],
  ["pumpfun", "Pump.fun", 0, "pump.fun", "coin", "", 0],
];

export const ALL_ADAPTERS: readonly TradingTerminalAdapter[] = SPECS.map(
  ([id, label, pri, hs, ps, pm, df]) => {
    const hosts = hs.split(","),
      paths = ps
        ? [
            new RegExp(`\\/(?:${ps})\\/([^/?#]+)`),
            ...(id === "pumpfun" ? [/^\/([^/?#]+)$/] : []),
          ]
        : [],
      params = pm ? [pm] : [],
      domFirst = Boolean(df),
      matchesHost = (h: string) =>
        hosts.some(
          (x) =>
            h === x ||
            ((x === "axiom.trade" ||
              x === "gmgn.ai" ||
              x === "terminal.trade") &&
              h.endsWith(`.${x}`)),
        ),
      fromUrl = (u: URL) => {
        for (const p of params) {
          const m = validMint(u.searchParams.get(p), domFirst);
          if (m) return m;
        }
        for (const re of paths) {
          const m = validMint(
            u.pathname.match(re)?.[1]?.split("_").at(-1),
            domFirst,
          );
          if (m) return m;
        }
        return null;
      },
      extractMint = (u: URL, d: Document) =>
        domFirst
          ? (extractMintFromDom(d, true) ?? fromUrl(u))
          : (fromUrl(u) ?? extractMintFromDom(d));
    return {
      id,
      label,
      tier: pri ? "priority" : "coverage",
      hosts,
      matchesHost,
      extractMint,
      extractTarget: (u, d) => {
        if (!matchesHost(u.hostname) || u.protocol !== "https:") return null;
        const seg = u.pathname.split("/").filter(Boolean),
          cp = u.searchParams.get("chain") ?? u.searchParams.get("chainId");
        if (
          (cp !== null && !isSol(cp)) ||
          ((id === "dexscreener" || id === "gmgn") && !isSol(seg[0] ?? "")) ||
          (id === "padre" && seg[0] === "trade" && seg[1] !== "solana")
        )
          return null;
        const address = extractMint(u, d);
        return address ? { address, chain: "solana" } : null;
      },
      getMountPoint: (d) => d.querySelector("main") ?? d.body,
      findChartContainer: (d) => findChart(d, EX[id]),
    };
  },
);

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
