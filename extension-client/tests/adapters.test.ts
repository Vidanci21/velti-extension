import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_ADAPTERS, resolveAdapter } from "../src/adapters";
import { WSOL_MINT } from "../src/adapters/solanaMint";

const mint = "9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU";
const cases: [string, string][] = [
  ["axiom", "https://axiom.trade/meme/"],
  ["axiom", "https://axiom.trade/token/"],
  ["gmgn", "https://gmgn.ai/sol/token/abc_"],
  ["fomo", "https://app.fomo.family/token/"],
  ["terminal", "https://terminal.trade/trade/"],
  ["padre", "https://trade.padre.gg/trade/solana/"],
  ["photon", "https://photon-sol.tinyastro.io/en/lp/"],
  ["bullx", "https://neo.bullx.io/terminal?address="],
  ["dexscreener", "https://dexscreener.com/solana/"],
  ["pumpfun", "https://pump.fun/coin/"],
];

describe("platform adapters", () => {
  it("covers nine hosts and URL formats with priority/coverage tiers", () => {
    expect(ALL_ADAPTERS).toHaveLength(9);
    const priorityIds = ALL_ADAPTERS.filter((a) => a.tier === "priority").map(
      (a) => a.id,
    );
    const coverageIds = ALL_ADAPTERS.filter((a) => a.tier === "coverage").map(
      (a) => a.id,
    );
    expect(priorityIds).toEqual(["axiom", "gmgn", "fomo", "terminal"]);
    expect(coverageIds).toEqual([
      "padre",
      "photon",
      "bullx",
      "dexscreener",
      "pumpfun",
    ]);

    for (const [id, prefix] of cases) {
      const url = `${prefix}${mint}`;
      const adapter = resolveAdapter(url);
      expect(adapter?.id).toBe(id);
      expect(adapter?.extractMint(new URL(url), document)).toBe(mint);
    }
  });

  it("finds chart containers non-destructively across all 9 adapters including TradingView iframes", () => {
    for (const adapter of ALL_ADAPTERS) {
      expect(typeof adapter.findChartContainer).toBe("function");
      document.body.innerHTML = "";
      expect(adapter.findChartContainer?.(document)).toBeNull();
      document.body.innerHTML =
        '<div class="wrapper"><div data-testid="chart-container" id="chart"></div></div>';
      const found = adapter.findChartContainer?.(document);
      expect(found?.id).toBe("chart");
    }

    const padre = ALL_ADAPTERS.find((item) => item.id === "padre")!;
    document.body.innerHTML =
      '<iframe id="tradingview_123" title="Financial Chart"></iframe>';
    const tvFrame = document.querySelector("iframe")!;
    tvFrame.getBoundingClientRect = () =>
      ({
        top: 60,
        left: 20,
        width: 800,
        height: 450,
        right: 820,
        bottom: 510,
        x: 20,
        y: 60,
        toJSON: () => ({}),
      }) as DOMRect;
    expect(padre.findChartContainer?.(document)).toBe(tvFrame);
  });

  it("keeps adapters strictly free of @solana/web3.js", () => {
    const solanaMintSource = readFileSync("src/adapters/solanaMint.ts", "utf8");
    const indexSource = readFileSync("src/adapters/index.ts", "utf8");
    expect(solanaMintSource).not.toContain("@solana/web3.js");
    expect(indexSource).not.toContain("@solana/web3.js");
  });

  it("uses DOM mint fallback and rejects invalid mint", () => {
    document.body.innerHTML = `<div data-mint="${mint}"></div>`;
    for (const adapter of ALL_ADAPTERS) {
      if (adapter.id === "dexscreener") continue;
      expect(
        adapter.extractMint(
          new URL(`https://${adapter.hosts[0]}/invalid`),
          document,
        ),
      ).toBe(mint);
    }
    document.body.innerHTML = "";
    expect(
      ALL_ADAPTERS[0]?.extractMint(
        new URL("https://axiom.trade/meme/invalid"),
        document,
      ),
    ).toBeNull();
  });

  it("skips WSOL on DexScreener", () => {
    const other = "9xQeWvG816bUx9EPf7FspnM9B3nMgWMPwFuQKkQ5eRsU";
    document.body.innerHTML = `<div data-mint="${WSOL_MINT}"></div><div data-mint="${other}"></div>`;
    expect(
      resolveAdapter("https://dexscreener.com/solana/invalid")?.extractMint(
        new URL("https://dexscreener.com/solana/invalid"),
        document,
      ),
    ).toBe(other);
  });
});

describe("mint detection security", () => {
  const ignored = [
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  ];
  it.each(ignored)("ignores program and stablecoin %s", (candidate) => {
    document.body.innerHTML = `<div data-mint="${candidate}"></div>`;
    const adapter = resolveAdapter("https://axiom.trade")!;
    expect(
      adapter.extractMint(
        new URL(`https://axiom.trade/meme/${candidate}`),
        document,
      ),
    ).toBeNull();
    document.body.innerHTML += `<div data-token-mint="${mint}"></div>`;
    expect(adapter.extractMint(new URL("https://axiom.trade/"), document)).toBe(
      mint,
    );
  });
  it.each(["", "   ", "\n\t"])(
    "falls through empty data-mint %j to data-token-mint",
    (empty) => {
      document.body.innerHTML = `<div data-mint="${empty}" data-token-mint="${mint}"></div>`;
      expect(
        resolveAdapter("https://axiom.trade")?.extractMint(
          new URL("https://axiom.trade/"),
          document,
        ),
      ).toBe(mint);
    },
  );
  it("falls through empty attributes to token link on same element", () => {
    document.body.innerHTML = `<a data-mint=" " data-token-mint="" href="https://solscan.io/token/${mint}">Token</a>`;
    expect(
      resolveAdapter("https://axiom.trade")?.extractMint(
        new URL("https://axiom.trade/"),
        document,
      ),
    ).toBe(mint);
  });
  it.each([
    "https://axiom.trade.evil.example/",
    "https://evilgmgn.ai/",
    "https://evil.example/",
  ])("rejects spoofed terminal host %s", (url) => {
    expect(resolveAdapter(url)).toBeNull();
  });
});
