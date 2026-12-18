import { describe, expect, it, vi } from "vitest";
import { PaperEngine } from "../src/background/paperEngine";
import { BackgroundState } from "../src/background/state";
import type { BackgroundDependencies } from "../src/background/types";
import * as fixtures from "./uiFixtures";

function makeEngine(solPriceUsd = 85, tokenPriceUsd = 0.001) {
  const state = new BackgroundState(() => 1_700_000_000_000);
  const deps = {
    getSolPriceUsd: () => solPriceUsd,
    api: {
      analysis: vi.fn(async (mint: string) => ({
        ...fixtures.analysis(mint),
        priceUsd: tokenPriceUsd,
      })),
    },
  } as unknown as BackgroundDependencies;
  return { state, deps, engine: new PaperEngine(state, deps) };
}

describe("PaperEngine", () => {
  it("configures starting balance, executes realistic paper buys & sells, and resets cleanly", async () => {
    const { state, engine } = makeEngine(85, 0.001);
    const snap = await engine.setConfig({
      enabled: true,
      startingSol: 5,
      reset: true,
    });
    expect(snap).toEqual({ enabled: true, startingSol: 5, solBalance: 5 });

    const buy = await engine.executeTrade({
      mint: fixtures.mintA,
      side: "buy",
      platform: "axiom",
      amountSol: 1,
      slippageBps: 250,
      priorityFeeLamports: 150_000,
      jitoTipLamports: 100_000,
    });
    expect(buy.signature.startsWith("PAPER_")).toBe(true);
    expect(buy.investedSol).toBe(1);
    expect(buy.tokens).toBeGreaterThan(80_000);
    expect(buy.solBalance).toBeLessThan(4);
    expect(engine.hasPosition(fixtures.mintA)).toBe(true);

    // Simulate +50% live price move via WebSocket tick
    state.prices.set(fixtures.mintA, 0.0015);
    const pos = await engine.getPaperTokenPosition(fixtures.mintA);
    expect(pos.paper).toBe(true);
    expect(pos.solPriceUsd).toBe(85);
    expect(pos.investedSol).toBe(1);
    expect(pos.token).toBeCloseTo(buy.tokens, 4);
    expect(pos.tokenUsd).toBeCloseTo(buy.tokens * 0.0015, 2);

    // Sell 100% and verify profit credited to virtual SOL balance
    const sell = await engine.executeTrade({
      mint: fixtures.mintA,
      side: "sell",
      platform: "axiom",
      sellPct: 100,
      slippageBps: 250,
      priorityFeeLamports: 150_000,
      jitoTipLamports: 100_000,
    });
    expect(sell.tokens).toBe(0);
    expect(sell.investedSol).toBe(0);
    expect(sell.solBalance).toBeGreaterThan(5.3);
    expect(engine.hasPosition(fixtures.mintA)).toBe(false);

    // Reset restores starting balance
    const reset = await engine.setConfig({
      enabled: true,
      startingSol: 10,
      reset: true,
    });
    expect(reset.solBalance).toBe(10);
  });

  it("persists and updates live cost basis across buys and partial/full sells", async () => {
    const { state, engine } = makeEngine(90, 0.002);
    state.prices.set(fixtures.mintA, 0.002);
    await engine.recordLiveTrade({
      wallet: fixtures.wallet,
      mint: fixtures.mintA,
      side: "buy",
      amountSol: 0.01,
    });
    const b1 = await engine.getLiveCostBasis(fixtures.wallet, fixtures.mintA);
    expect(b1).toEqual({ investedSol: 0.01, entryPriceUsd: 0.002 });

    await engine.recordLiveTrade({
      wallet: fixtures.wallet,
      mint: fixtures.mintA,
      side: "sell",
      sellPct: 50,
    });
    const b2 = await engine.getLiveCostBasis(fixtures.wallet, fixtures.mintA);
    expect(b2?.investedSol).toBeCloseTo(0.005, 6);

    await engine.recordLiveTrade({
      wallet: fixtures.wallet,
      mint: fixtures.mintA,
      side: "sell",
      sellPct: 100,
    });
    expect(
      await engine.getLiveCostBasis(fixtures.wallet, fixtures.mintA),
    ).toBeUndefined();
  });

  it("builds synced ChainBalancesResponse for Popup odometer & asset list", async () => {
    const { state, engine } = makeEngine(100, 0.01);
    await engine.setConfig({ enabled: true, startingSol: 10, reset: true });

    const initial = await engine.getPaperBalances(fixtures.wallet);
    expect(initial.balances).toHaveLength(1);
    expect(initial.balances[0]?.symbol).toBe("SOL");
    expect(initial.balances[0]?.uiBalance).toBe("10");
    expect(initial.totalUsd).toBeCloseTo(1000, 2);

    await engine.executeTrade({
      mint: fixtures.mintA,
      side: "buy",
      platform: "axiom",
      amountSol: 2,
      slippageBps: 100,
    });
    state.prices.set(fixtures.mintA, 0.015);

    const afterBuy = await engine.getPaperBalances(fixtures.wallet);
    expect(afterBuy.balances).toHaveLength(2);
    expect(Number(afterBuy.balances[0]?.uiBalance)).toBeLessThan(8);
    expect(afterBuy.balances[1]?.address).toBe(fixtures.mintA);
    expect(afterBuy.totalUsd).toBeGreaterThan(1050);
  });

  it("tracks paper fee tier savings, tier progression, and trade history with realized PnL", async () => {
    const { state, engine } = makeEngine(100, 0.01);
    await engine.setConfig({ enabled: true, startingSol: 200, reset: true });

    // Buy 100 SOL ($10,000 volume) on GMGN (100 bps base vs 65 bps Starter -> $35 saved)
    await engine.executeTrade({
      mint: fixtures.mintA,
      side: "buy",
      platform: "gmgn",
      amountSol: 100,
      slippageBps: 100,
      priceUsd: 0.01,
    });

    const stats1 = await engine.getPaperStats(fixtures.wallet);
    expect(stats1.cumulativeVolumeUsd).toBeCloseTo(10_000, 1);
    expect(stats1.currentTier.code).toBe("STARTER_65");
    expect(stats1.totalFeesPaidUsd).toBeCloseTo(65, 1);
    expect(stats1.totalSavedUsd).toBeCloseTo(35, 1);
    expect(stats1.tradesCount).toBe(1);

    // Price rises +20% -> sell 100% -> volume crosses $15k -> upgrades to TRADER_45
    state.prices.set(fixtures.mintA, 0.012);
    await engine.executeTrade({
      mint: fixtures.mintA,
      side: "sell",
      platform: "gmgn",
      sellPct: 100,
      slippageBps: 100,
      priceUsd: 0.012,
    });

    const stats2 = await engine.getPaperStats(fixtures.wallet);
    expect(stats2.cumulativeVolumeUsd).toBeGreaterThan(20_000);
    expect(stats2.currentTier.code).toBe("TRADER_45");
    expect(stats2.totalSavedUsd).toBeGreaterThan(70);
    expect(stats2.tradesCount).toBe(2);

    // Record a live trade and verify both paper & live history + selective clearing
    await engine.recordLiveTrade({
      wallet: fixtures.wallet,
      mint: fixtures.mintA,
      side: "buy",
      platform: "axiom",
      amountSol: 0.5,
      grossVolumeUsd: 50,
      appliedTierBps: 65,
      feeUsd: 0.325,
      savedUsd: 0.15,
      signature: "5xLiveSig1234567890",
    });

    const hist = await engine.getTradeHistory();
    expect(hist).toHaveLength(3);
    expect(hist[0]?.mode).toBe("live");
    expect(hist[0]?.savedUsd).toBeCloseTo(0.15, 3);
    expect(hist[1]?.mode).toBe("paper");
    expect(hist[1]?.side).toBe("sell");
    expect(hist[1]?.pnlSol).toBeGreaterThan(15);
    expect(hist[1]?.pnlPct).toBeGreaterThan(15);

    const onlyLive = await engine.clearTradeHistory("paper");
    expect(onlyLive).toHaveLength(1);
    expect(onlyLive[0]?.mode).toBe("live");

    // Reset clears paper volume/savings
    await engine.setConfig({ enabled: true, startingSol: 10, reset: true });
    const resetStats = await engine.getPaperStats(fixtures.wallet);
    expect(resetStats.cumulativeVolumeUsd).toBe(0);
    expect(resetStats.totalSavedUsd).toBe(0);
    expect(resetStats.tradesCount).toBe(0);
  });

  it("preserves paper balance on startingSol change without reset, ignores unresolvable live price, and cancels stale in-flight buy after reset", async () => {
    const { engine } = makeEngine(100, 0.01);
    await engine.setConfig({ enabled: true, startingSol: 10, reset: true });
    await engine.executeTrade({
      mint: fixtures.mintA,
      side: "buy",
      platform: "axiom",
      amountSol: 2,
      slippageBps: 100,
      priceUsd: 0.01,
    });
    const afterChange = await engine.setConfig({
      enabled: true,
      startingSol: 25,
      reset: false,
    });
    expect(afterChange.startingSol).toBe(25);
    expect(afterChange.solBalance).toBeLessThan(8.01);
    expect(engine.hasPosition(fixtures.mintA)).toBe(true);

    // Unresolvable live price must not write synthetic 0.000001 entry price
    const { engine: noPriceEngine } = makeEngine(100, 0);
    await noPriceEngine.recordLiveTrade({
      wallet: fixtures.wallet,
      mint: fixtures.mintB,
      side: "buy",
      platform: "axiom",
      amountSol: 1,
    });
    expect(
      await noPriceEngine.getLiveCostBasis(fixtures.wallet, fixtures.mintB),
    ).toBeUndefined();

    // Concurrent reset while a paper buy is awaiting price fetch invalidates the stale buy
    const resolvers: Array<
      (val: ReturnType<typeof fixtures.analysis>) => void
    > = [];
    const state = new BackgroundState(() => 1_700_000_000_000);
    const deps = {
      getSolPriceUsd: () => 100,
      api: {
        analysis: vi.fn(
          () =>
            new Promise((resolve) => {
              resolvers.push(resolve);
            }),
        ),
      },
    } as unknown as BackgroundDependencies;
    const raceEngine = new PaperEngine(state, deps);
    await raceEngine.setConfig({ enabled: true, startingSol: 10, reset: true });
    const pendingBuy = raceEngine.executeTrade({
      mint: fixtures.mintA,
      side: "buy",
      platform: "axiom",
      amountSol: 1,
      slippageBps: 100,
    });
    await vi.waitFor(() => expect(resolvers.length).toBeGreaterThan(0));
    await raceEngine.setConfig({
      enabled: true,
      startingSol: 10,
      reset: true,
    });
    for (const resolve of resolvers) {
      resolve({ ...fixtures.analysis(fixtures.mintA), priceUsd: 0.01 });
    }
    await expect(pendingBuy).rejects.toThrow(/changed during trade/i);
    expect(raceEngine.hasPosition(fixtures.mintA)).toBe(false);
  });
});
