import {
  type ChainBalancesResponse,
  FEE_TIER_CONFIGS,
  type FeeTierConfig,
  PLATFORM_BASE_FEE_BPS,
  REFERRAL_PROGRAM_CONFIG,
  type TokenBalanceItem,
  TRADING_PLATFORMS,
  type TradingPlatform,
  type UserStatsResponse,
} from "../../../shared-contracts/api-types";
import { PAPER_STORAGE_KEY } from "../shared/hudProtocol";
import {
  type HudTokenPosition,
  type PaperStateSnapshot,
  type PaperTradeResult,
  TRADE_HISTORY_STORAGE_KEY,
  type TradeHistoryEntry,
} from "../shared/messages";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies } from "./types";

const LIVE_BASIS_STORAGE_KEY = "velti_live_basis_v1";
const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const DEFAULT_STARTING_SOL = 10;
const MAX_HISTORY_ITEMS = 200;

function getTierForVolume(volumeUsd: number): FeeTierConfig {
  let active = FEE_TIER_CONFIGS[0]!;
  for (const tier of FEE_TIER_CONFIGS) {
    if (volumeUsd >= tier.minVolumeUsd) active = tier;
  }
  return active;
}

export interface PaperPosition {
  readonly mint: string;
  readonly tokens: number;
  readonly investedSol: number;
  readonly entryPriceUsd: number;
  readonly symbol?: string;
  readonly name?: string;
}

interface StoredPaperState {
  enabled: boolean;
  startingSol: number;
  solBalance: number;
  positions: Record<string, PaperPosition>;
  cumulativeVolumeUsd: number;
  totalFeesPaidUsd: number;
  totalSavedUsd: number;
  tradesCount: number;
}

export interface LiveCostBasis {
  readonly investedSol: number;
  readonly entryPriceUsd: number;
}

export interface PaperTradeInput {
  readonly mint: string;
  readonly side: "buy" | "sell";
  readonly platform: TradingPlatform;
  readonly amountSol?: number;
  readonly sellPct?: number;
  readonly slippageBps: number;
  readonly priorityFeeLamports?: number;
  readonly jitoTipLamports?: number;
  readonly priceUsd?: number;
}

const isPosNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0;
const isNonNegNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

function toRawBalanceString(uiAmount: number, decimals: number): string {
  if (!Number.isFinite(uiAmount) || uiAmount <= 0) return "0";
  const scaled = Math.round(uiAmount * 10 ** decimals);
  if (!Number.isFinite(scaled) || scaled <= 0) return "0";
  if (scaled > Number.MAX_SAFE_INTEGER) {
    const fixed = uiAmount.toFixed(decimals);
    const [whole = "0", frac = ""] = fixed.split(".");
    const digits =
      `${whole}${frac.padEnd(decimals, "0").slice(0, decimals)}`.replace(
        /^0+/,
        "",
      );
    return digits || "0";
  }
  return BigInt(scaled).toString();
}

function readChromeLocal(key: string): Promise<unknown> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      return chrome.storage.local.get(key).then((r) => r?.[key]);
    }
  } catch {
    // Non-extension test environment
  }
  return Promise.resolve(undefined);
}

function writeChromeLocal(key: string, value: unknown): Promise<void> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      return chrome.storage.local.set({ [key]: value });
    }
  } catch {
    // Non-extension test environment
  }
  return Promise.resolve();
}

export class PaperEngine {
  private paper: StoredPaperState = {
    enabled: false,
    startingSol: DEFAULT_STARTING_SOL,
    solBalance: DEFAULT_STARTING_SOL,
    positions: {},
    cumulativeVolumeUsd: 0,
    totalFeesPaidUsd: 0,
    totalSavedUsd: 0,
    tradesCount: 0,
  };
  private liveBasis: Record<string, LiveCostBasis> = {};
  private history: TradeHistoryEntry[] = [];
  private hydrated = false;
  private hydrationPromise?: Promise<void>;
  private mutationQueue: Promise<void> = Promise.resolve();
  private resetGen = 0;

  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
  ) {}

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.mutationQueue.catch(() => undefined).then(work);
    this.mutationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    if (!this.hydrationPromise) {
      this.hydrationPromise = (async () => {
        const [rawPaper, rawBasis, rawHistory] = await Promise.all([
          readChromeLocal(PAPER_STORAGE_KEY),
          readChromeLocal(LIVE_BASIS_STORAGE_KEY),
          readChromeLocal(TRADE_HISTORY_STORAGE_KEY),
        ]);
        if (rawPaper && typeof rawPaper === "object") {
          const p = rawPaper as Record<string, unknown>;
          const startingSol = isPosNum(p.startingSol)
            ? p.startingSol
            : DEFAULT_STARTING_SOL;
          const solBalance = isNonNegNum(p.solBalance)
            ? p.solBalance
            : startingSol;
          const enabled = typeof p.enabled === "boolean" ? p.enabled : false;
          const cumulativeVolumeUsd = isNonNegNum(p.cumulativeVolumeUsd)
            ? p.cumulativeVolumeUsd
            : 0;
          const totalFeesPaidUsd = isNonNegNum(p.totalFeesPaidUsd)
            ? p.totalFeesPaidUsd
            : 0;
          const totalSavedUsd = isNonNegNum(p.totalSavedUsd)
            ? p.totalSavedUsd
            : 0;
          const tradesCount = isNonNegNum(p.tradesCount)
            ? Math.floor(p.tradesCount)
            : 0;
          const positions: Record<string, PaperPosition> = {};
          if (p.positions && typeof p.positions === "object") {
            for (const [mint, val] of Object.entries(
              p.positions as Record<string, unknown>,
            )) {
              if (!val || typeof val !== "object") continue;
              const rec = val as Record<string, unknown>;
              if (
                isPosNum(rec.tokens) &&
                isPosNum(rec.investedSol) &&
                isPosNum(rec.entryPriceUsd)
              ) {
                positions[mint] = {
                  mint,
                  tokens: rec.tokens,
                  investedSol: rec.investedSol,
                  entryPriceUsd: rec.entryPriceUsd,
                  ...(typeof rec.symbol === "string" && rec.symbol
                    ? { symbol: rec.symbol }
                    : {}),
                  ...(typeof rec.name === "string" && rec.name
                    ? { name: rec.name }
                    : {}),
                };
              }
            }
          }
          this.paper = {
            enabled,
            startingSol,
            solBalance,
            positions,
            cumulativeVolumeUsd,
            totalFeesPaidUsd,
            totalSavedUsd,
            tradesCount,
          };
        }
        if (rawBasis && typeof rawBasis === "object") {
          const next: Record<string, LiveCostBasis> = {};
          for (const [k, val] of Object.entries(
            rawBasis as Record<string, unknown>,
          )) {
            if (!val || typeof val !== "object") continue;
            const rec = val as Record<string, unknown>;
            if (isPosNum(rec.investedSol) && isPosNum(rec.entryPriceUsd)) {
              next[k] = {
                investedSol: rec.investedSol,
                entryPriceUsd: rec.entryPriceUsd,
              };
            }
          }
          this.liveBasis = next;
        }
        if (Array.isArray(rawHistory)) {
          const items: TradeHistoryEntry[] = [];
          for (const item of rawHistory) {
            if (!item || typeof item !== "object") continue;
            const r = item as Record<string, unknown>;
            if (
              typeof r.id === "string" &&
              (r.mode === "paper" || r.mode === "live") &&
              (r.side === "buy" || r.side === "sell") &&
              typeof r.mint === "string" &&
              typeof r.symbol === "string" &&
              typeof r.platform === "string" &&
              TRADING_PLATFORMS.includes(r.platform as TradingPlatform) &&
              isNonNegNum(r.amountSol) &&
              isNonNegNum(r.tokens) &&
              isNonNegNum(r.priceUsd) &&
              isNonNegNum(r.volumeUsd) &&
              isNonNegNum(r.feeUsd) &&
              isNonNegNum(r.savedUsd) &&
              isNonNegNum(r.tierBps) &&
              typeof r.signature === "string" &&
              isPosNum(r.timestamp)
            ) {
              items.push({
                id: r.id,
                mode: r.mode,
                side: r.side,
                mint: r.mint,
                symbol: r.symbol,
                platform: r.platform as TradingPlatform,
                amountSol: r.amountSol,
                tokens: r.tokens,
                priceUsd: r.priceUsd,
                volumeUsd: r.volumeUsd,
                feeUsd: r.feeUsd,
                savedUsd: r.savedUsd,
                tierBps: r.tierBps,
                ...(typeof r.pnlSol === "number" && Number.isFinite(r.pnlSol)
                  ? { pnlSol: r.pnlSol }
                  : {}),
                ...(typeof r.pnlPct === "number" && Number.isFinite(r.pnlPct)
                  ? { pnlPct: r.pnlPct }
                  : {}),
                signature: r.signature,
                timestamp: r.timestamp,
              });
            }
          }
          this.history = items.slice(0, MAX_HISTORY_ITEMS);
        }
        this.hydrated = true;
      })().finally(() => {
        this.hydrationPromise = undefined;
      });
    }
    await this.hydrationPromise;
  }

  isEnabled(): boolean {
    return this.paper.enabled;
  }

  hasPosition(mint: string): boolean {
    const pos = this.paper.positions[mint];
    return Boolean(pos && pos.tokens > 0);
  }

  async getSnapshot(): Promise<PaperStateSnapshot> {
    await this.ensureHydrated();
    return {
      enabled: this.paper.enabled,
      startingSol: this.paper.startingSol,
      solBalance: this.paper.solBalance,
    };
  }

  async setConfig(input: {
    readonly enabled: boolean;
    readonly startingSol?: number;
    readonly reset?: boolean;
  }): Promise<PaperStateSnapshot> {
    await this.ensureHydrated();
    return this.serialize(async () => {
      const nextStart =
        input.startingSol !== undefined &&
        Number.isFinite(input.startingSol) &&
        input.startingSol >= 0.01 &&
        input.startingSol <= 100_000
          ? Math.round(input.startingSol * 10_000) / 10_000
          : this.paper.startingSol;
      const shouldReset = Boolean(input.reset);
      if (shouldReset || input.enabled !== this.paper.enabled) {
        this.resetGen += 1;
      }
      this.paper = {
        enabled: input.enabled,
        startingSol: nextStart,
        solBalance: shouldReset ? nextStart : this.paper.solBalance,
        positions: shouldReset ? {} : this.paper.positions,
        cumulativeVolumeUsd: shouldReset ? 0 : this.paper.cumulativeVolumeUsd,
        totalFeesPaidUsd: shouldReset ? 0 : this.paper.totalFeesPaidUsd,
        totalSavedUsd: shouldReset ? 0 : this.paper.totalSavedUsd,
        tradesCount: shouldReset ? 0 : this.paper.tradesCount,
      };
      await writeChromeLocal(PAPER_STORAGE_KEY, this.paper);
      return {
        enabled: this.paper.enabled,
        startingSol: this.paper.startingSol,
        solBalance: this.paper.solBalance,
      };
    });
  }

  async getPaperStats(wallet: string): Promise<UserStatsResponse> {
    await this.ensureHydrated();
    const volume = this.paper.cumulativeVolumeUsd;
    const currentTier = getTierForVolume(volume);
    const nextTier =
      FEE_TIER_CONFIGS.find((t) => t.minVolumeUsd > volume) ?? null;
    return {
      wallet,
      referralCode: "PAPER",
      referredBy: null,
      referralBoundAt: null,
      currentReferralSharePct: REFERRAL_PROGRAM_CONFIG.earlySharePct,
      referralDaysRemainingAt35: REFERRAL_PROGRAM_CONFIG.earlyWindowDays,
      cumulativeVolumeUsd: Number(volume.toFixed(2)),
      currentTier,
      nextTier,
      volumeToNextTierUsd: nextTier
        ? Math.max(0, Number((nextTier.minVolumeUsd - volume).toFixed(2)))
        : 0,
      totalFeesPaidUsd: Number(this.paper.totalFeesPaidUsd.toFixed(4)),
      totalSavedUsd: Number(this.paper.totalSavedUsd.toFixed(4)),
      referralEarningsUsd: 0,
      activeReferralsCount: 0,
      tradesCount: this.paper.tradesCount,
    };
  }

  async getTradeHistory(): Promise<readonly TradeHistoryEntry[]> {
    await this.ensureHydrated();
    return [...this.history];
  }

  async clearTradeHistory(
    mode?: "paper" | "live",
  ): Promise<readonly TradeHistoryEntry[]> {
    await this.ensureHydrated();
    return this.serialize(async () => {
      this.history = mode
        ? this.history.filter((entry) => entry.mode !== mode)
        : [];
      await writeChromeLocal(TRADE_HISTORY_STORAGE_KEY, this.history);
      return [...this.history];
    });
  }

  async clearLiveWalletState(): Promise<void> {
    await this.ensureHydrated();
    await this.serialize(async () => {
      this.liveBasis = {};
      this.history = this.history.filter((entry) => entry.mode !== "live");
      await Promise.all([
        writeChromeLocal(LIVE_BASIS_STORAGE_KEY, this.liveBasis),
        writeChromeLocal(TRADE_HISTORY_STORAGE_KEY, this.history),
      ]);
    });
  }

  private async appendHistory(entry: TradeHistoryEntry): Promise<void> {
    this.history = [entry, ...this.history].slice(0, MAX_HISTORY_ITEMS);
    await writeChromeLocal(TRADE_HISTORY_STORAGE_KEY, this.history);
  }

  private async resolveTokenMeta(
    mint: string,
    fallbackSymbol?: string,
    fallbackName?: string,
  ): Promise<{ symbol: string; name: string }> {
    if (fallbackSymbol) {
      return { symbol: fallbackSymbol, name: fallbackName ?? fallbackSymbol };
    }
    try {
      const analysis = await this.deps.api.analysis(mint);
      if (analysis.symbol) {
        return {
          symbol: analysis.symbol,
          name: analysis.name || analysis.symbol,
        };
      }
    } catch {
      // Fallback below
    }
    const short = `${mint.slice(0, 4)}…${mint.slice(-4)}`;
    return { symbol: short, name: short };
  }

  async resolveSolPriceUsd(): Promise<number> {
    const injected = this.deps.getSolPriceUsd?.();
    if (isPosNum(injected)) return injected;
    if (isPosNum(this.state.solPriceUsd)) return this.state.solPriceUsd;
    try {
      const solAnalysis = await this.deps.api.analysis(WRAPPED_SOL_MINT);
      if (isPosNum(solAnalysis.priceUsd)) {
        this.state.solPriceUsd = solAnalysis.priceUsd;
        return solAnalysis.priceUsd;
      }
    } catch {
      // Fallback handled below
    }
    return 0;
  }

  async resolveTokenPriceUsd(
    mint: string,
    hintPriceUsd?: number,
  ): Promise<number> {
    if (isPosNum(hintPriceUsd)) return hintPriceUsd;
    const liveTick = this.state.prices.get(mint);
    if (isPosNum(liveTick)) return liveTick;
    try {
      const analysis = await this.deps.api.analysis(mint);
      if (isPosNum(analysis.priceUsd)) return analysis.priceUsd;
    } catch {
      // Fallback below
    }
    return this.paper.positions[mint]?.entryPriceUsd ?? 0;
  }

  async getPaperTokenPosition(mint: string): Promise<HudTokenPosition> {
    await this.ensureHydrated();
    const [solPriceUsd, tokenPriceUsd] = await Promise.all([
      this.resolveSolPriceUsd(),
      this.resolveTokenPriceUsd(mint),
    ]);
    const pos = this.paper.positions[mint];
    const tokens = pos?.tokens ?? 0;
    const tokenUsd =
      tokens > 0 && tokenPriceUsd > 0 ? tokens * tokenPriceUsd : 0;
    return {
      sol: this.paper.solBalance,
      token: tokens,
      tokenUsd,
      ...(solPriceUsd > 0 ? { solPriceUsd } : {}),
      ...(pos
        ? { investedSol: pos.investedSol, entryPriceUsd: pos.entryPriceUsd }
        : {}),
      paper: true,
    };
  }

  async getPaperBalances(wallet: string): Promise<ChainBalancesResponse> {
    await this.ensureHydrated();
    const solPriceUsd = await this.resolveSolPriceUsd();
    const solBalance = this.paper.solBalance;
    const solValueUsd = solPriceUsd > 0 ? solBalance * solPriceUsd : 0;
    const items: TokenBalanceItem[] = [
      {
        address: null,
        symbol: "SOL",
        name: "Solana",
        decimals: 9,
        rawBalance: toRawBalanceString(solBalance, 9),
        uiBalance: solBalance.toString(),
        priceUsd: solPriceUsd,
        valueUsd: solValueUsd,
        isNative: true,
        isStablecoin: false,
      },
    ];
    const openPositions = Object.values(this.paper.positions).filter(
      (p) => p.tokens > 0,
    );
    const resolvedTokens = await Promise.all(
      openPositions.map(async (pos) => {
        const priceUsd = await this.resolveTokenPriceUsd(pos.mint);
        const valueUsd = priceUsd > 0 ? pos.tokens * priceUsd : 0;
        const shortMint =
          pos.mint.length > 8
            ? `${pos.mint.slice(0, 4)}...${pos.mint.slice(-4)}`
            : pos.mint;
        return {
          address: pos.mint,
          symbol: pos.symbol ?? shortMint,
          name: pos.name ?? pos.symbol ?? shortMint,
          decimals: 6,
          rawBalance: toRawBalanceString(pos.tokens, 6),
          uiBalance: pos.tokens.toString(),
          priceUsd,
          valueUsd,
          isNative: false,
          isStablecoin: false,
        } satisfies TokenBalanceItem;
      }),
    );
    items.push(...resolvedTokens);
    const totalUsd = items.reduce((sum, item) => sum + item.valueUsd, 0);
    return {
      chain: "solana",
      wallet,
      nativeSymbol: "SOL",
      totalUsd,
      balances: items,
      updatedAt: new Date(this.state.now()).toISOString(),
      mode: this.state.backendMode,
    };
  }

  async executeTrade(input: PaperTradeInput): Promise<PaperTradeResult> {
    await this.ensureHydrated();
    if (!this.paper.enabled) {
      throw new Error("Paper trading mode is disabled");
    }
    const gen = this.resetGen;
    const existingPos = this.paper.positions[input.mint];
    const [solPriceUsd, marketPriceUsd, meta] = await Promise.all([
      this.resolveSolPriceUsd(),
      this.resolveTokenPriceUsd(input.mint, input.priceUsd),
      this.resolveTokenMeta(input.mint, existingPos?.symbol, existingPos?.name),
    ]);
    if (!isPosNum(solPriceUsd)) {
      throw new Error("Live SOL price unavailable for paper trade");
    }
    if (!isPosNum(marketPriceUsd)) {
      throw new Error("Live token price unavailable for paper trade");
    }

    return this.serialize(async () => {
      if (!this.paper.enabled || this.resetGen !== gen) {
        throw new Error("Paper trading mode changed during trade");
      }
      const activeTier = getTierForVolume(this.paper.cumulativeVolumeUsd);
      const appliedTierBps = activeTier.bps;
      const baseFeeBps = PLATFORM_BASE_FEE_BPS[input.platform] ?? 100;
      const feeRate = appliedTierBps / 10_000;
      const networkFeeSol =
        ((input.priorityFeeLamports ?? 0) + (input.jitoTipLamports ?? 0)) / 1e9;
      const impactRate = Math.min(Math.max(input.slippageBps, 10), 50) / 10_000;
      const now = this.state.now();
      const signature = `PAPER_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

      if (input.side === "buy") {
        const amountSol = input.amountSol ?? 0;
        if (!isPosNum(amountSol)) throw new Error("Invalid buy amount");
        const protocolFeeSol = amountSol * feeRate;
        const totalFeeSol = protocolFeeSol + networkFeeSol;
        const totalCostSol = amountSol + totalFeeSol;
        if (this.paper.solBalance + 1e-9 < totalCostSol) {
          throw new Error(
            `Insufficient paper SOL (${this.paper.solBalance.toFixed(4)} SOL)`,
          );
        }
        const execPriceUsd = marketPriceUsd * (1 + impactRate);
        const grossVolumeUsd = amountSol * solPriceUsd;
        const feeUsd = (grossVolumeUsd * appliedTierBps) / 10_000;
        const savedUsd = Math.max(
          0,
          (grossVolumeUsd * (baseFeeBps - appliedTierBps)) / 10_000,
        );
        const tokensBought = grossVolumeUsd / execPriceUsd;
        if (!isPosNum(tokensBought) || tokensBought > 1e18) {
          throw new Error("Token price out of range for paper trade");
        }
        const prev = this.paper.positions[input.mint];
        const nextTokens = (prev?.tokens ?? 0) + tokensBought;
        const nextInvestedSol = (prev?.investedSol ?? 0) + amountSol;
        const prevCostUsd = prev ? prev.tokens * prev.entryPriceUsd : 0;
        const nextEntryPriceUsd =
          nextTokens > 0
            ? (prevCostUsd + grossVolumeUsd) / nextTokens
            : execPriceUsd;

        this.paper.solBalance = Math.max(
          0,
          this.paper.solBalance - totalCostSol,
        );
        this.paper.cumulativeVolumeUsd += grossVolumeUsd;
        this.paper.totalFeesPaidUsd += feeUsd;
        this.paper.totalSavedUsd += savedUsd;
        this.paper.tradesCount += 1;
        this.paper.positions[input.mint] = {
          mint: input.mint,
          tokens: nextTokens,
          investedSol: nextInvestedSol,
          entryPriceUsd: nextEntryPriceUsd,
          symbol: meta.symbol,
          name: meta.name,
        };
        await Promise.all([
          writeChromeLocal(PAPER_STORAGE_KEY, this.paper),
          this.appendHistory({
            id: signature,
            mode: "paper",
            side: "buy",
            mint: input.mint,
            symbol: meta.symbol,
            platform: input.platform,
            amountSol,
            tokens: tokensBought,
            priceUsd: execPriceUsd,
            volumeUsd: grossVolumeUsd,
            feeUsd,
            savedUsd,
            tierBps: appliedTierBps,
            signature,
            timestamp: now,
          }),
        ]);
        return {
          signature,
          solBalance: this.paper.solBalance,
          tokens: nextTokens,
          investedSol: nextInvestedSol,
          entryPriceUsd: nextEntryPriceUsd,
          execPriceUsd,
          feeSol: totalFeeSol,
        };
      }

      const sellPct = input.sellPct ?? 0;
      if (!isPosNum(sellPct) || sellPct > 100) {
        throw new Error("Invalid sell percentage");
      }
      const existing = this.paper.positions[input.mint];
      if (!existing || existing.tokens <= 0) {
        throw new Error("No paper token balance to sell");
      }
      const fraction = sellPct >= 100 ? 1 : sellPct / 100;
      const tokensSold = existing.tokens * fraction;
      const execPriceUsd = marketPriceUsd * (1 - impactRate);
      const grossVolumeUsd = tokensSold * execPriceUsd;
      const grossSol = grossVolumeUsd / solPriceUsd;
      const protocolFeeSol = grossSol * feeRate;
      const totalFeeSol = protocolFeeSol + networkFeeSol;
      const netSol = Math.max(0, grossSol - totalFeeSol);
      const feeUsd = (grossVolumeUsd * appliedTierBps) / 10_000;
      const savedUsd = Math.max(
        0,
        (grossVolumeUsd * (baseFeeBps - appliedTierBps)) / 10_000,
      );
      const costBasisSol = existing.investedSol * fraction;
      const pnlSol = netSol - costBasisSol;
      const pnlPct = costBasisSol > 0 ? (pnlSol / costBasisSol) * 100 : 0;

      this.paper.solBalance += netSol;
      this.paper.cumulativeVolumeUsd += grossVolumeUsd;
      this.paper.totalFeesPaidUsd += feeUsd;
      this.paper.totalSavedUsd += savedUsd;
      this.paper.tradesCount += 1;

      const historyEntry: TradeHistoryEntry = {
        id: signature,
        mode: "paper",
        side: "sell",
        mint: input.mint,
        symbol: existing.symbol ?? meta.symbol,
        platform: input.platform,
        amountSol: netSol,
        tokens: tokensSold,
        priceUsd: execPriceUsd,
        volumeUsd: grossVolumeUsd,
        feeUsd,
        savedUsd,
        tierBps: appliedTierBps,
        pnlSol,
        pnlPct,
        signature,
        timestamp: now,
      };

      const remainingTokens = Math.max(0, existing.tokens - tokensSold);
      const remainingInvested = Math.max(
        0,
        existing.investedSol * (1 - fraction),
      );
      if (
        sellPct >= 100 ||
        remainingTokens < 1e-12 ||
        remainingInvested < 1e-9
      ) {
        delete this.paper.positions[input.mint];
        await Promise.all([
          writeChromeLocal(PAPER_STORAGE_KEY, this.paper),
          this.appendHistory(historyEntry),
        ]);
        return {
          signature,
          solBalance: this.paper.solBalance,
          tokens: 0,
          investedSol: 0,
          entryPriceUsd: null,
          execPriceUsd,
          feeSol: totalFeeSol,
        };
      }
      this.paper.positions[input.mint] = {
        mint: input.mint,
        tokens: remainingTokens,
        investedSol: remainingInvested,
        entryPriceUsd: existing.entryPriceUsd,
        symbol: existing.symbol ?? meta.symbol,
        name: existing.name ?? meta.name,
      };
      await Promise.all([
        writeChromeLocal(PAPER_STORAGE_KEY, this.paper),
        this.appendHistory(historyEntry),
      ]);
      return {
        signature,
        solBalance: this.paper.solBalance,
        tokens: remainingTokens,
        investedSol: remainingInvested,
        entryPriceUsd: existing.entryPriceUsd,
        execPriceUsd,
        feeSol: totalFeeSol,
      };
    });
  }

  async getLiveCostBasis(
    wallet: string,
    mint: string,
  ): Promise<LiveCostBasis | undefined> {
    await this.ensureHydrated();
    return this.liveBasis[`${wallet}:${mint}`];
  }

  async recordLiveTrade(params: {
    readonly wallet: string;
    readonly mint: string;
    readonly side: "buy" | "sell";
    readonly platform?: TradingPlatform;
    readonly amountSol?: number;
    readonly sellPct?: number;
    readonly priceUsd?: number;
    readonly grossVolumeUsd?: number;
    readonly appliedTierBps?: number;
    readonly feeUsd?: number;
    readonly savedUsd?: number;
    readonly signature?: string;
  }): Promise<void> {
    await this.ensureHydrated();
    const key = `${params.wallet}:${params.mint}`;
    const [solPriceUsd, fetchedPriceUsd, meta] = await Promise.all([
      this.resolveSolPriceUsd(),
      this.resolveTokenPriceUsd(params.mint, params.priceUsd),
      params.signature && params.platform
        ? this.resolveTokenMeta(params.mint)
        : Promise.resolve(null),
    ]);

    await this.serialize(async () => {
      const prev = this.liveBasis[key];
      const px =
        (isPosNum(fetchedPriceUsd) ? fetchedPriceUsd : undefined) ??
        prev?.entryPriceUsd ??
        0;
      const volumeUsd = isNonNegNum(params.grossVolumeUsd)
        ? params.grossVolumeUsd
        : isPosNum(params.amountSol) && solPriceUsd > 0
          ? params.amountSol * solPriceUsd
          : 0;
      const amountSol = isPosNum(params.amountSol)
        ? params.amountSol
        : solPriceUsd > 0 && volumeUsd > 0
          ? volumeUsd / solPriceUsd
          : 0;
      let pnlSol: number | undefined;
      let pnlPct: number | undefined;

      if (params.side === "buy") {
        if (isPosNum(amountSol)) {
          const nextInvested = (prev?.investedSol ?? 0) + amountSol;
          const nextEntry =
            px > 0
              ? prev && prev.investedSol > 0 && prev.entryPriceUsd > 0
                ? nextInvested /
                  (prev.investedSol / prev.entryPriceUsd + amountSol / px)
                : px
              : (prev?.entryPriceUsd ?? 0);
          if (nextEntry > 0) {
            this.liveBasis[key] = {
              investedSol: nextInvested,
              entryPriceUsd: nextEntry,
            };
            await writeChromeLocal(LIVE_BASIS_STORAGE_KEY, this.liveBasis);
          }
        }
      } else if (prev) {
        const sellPct = params.sellPct ?? 0;
        const fraction = sellPct >= 100 ? 1 : Math.max(0, sellPct / 100);
        const costBasisSol = prev.investedSol * fraction;
        if (costBasisSol > 0 && amountSol > 0) {
          pnlSol = amountSol - costBasisSol;
          pnlPct = (pnlSol / costBasisSol) * 100;
        }
        const remainingInvested = Math.max(
          0,
          prev.investedSol * (1 - fraction),
        );
        if (sellPct >= 100 || remainingInvested < 1e-9) {
          delete this.liveBasis[key];
        } else if (sellPct > 0) {
          this.liveBasis[key] = {
            investedSol: remainingInvested,
            entryPriceUsd: prev.entryPriceUsd,
          };
        }
        await writeChromeLocal(LIVE_BASIS_STORAGE_KEY, this.liveBasis);
      }

      if (params.signature && params.platform && meta) {
        const tierBps = isNonNegNum(params.appliedTierBps)
          ? params.appliedTierBps
          : (FEE_TIER_CONFIGS[0]?.bps ?? 65);
        const baseBps = PLATFORM_BASE_FEE_BPS[params.platform] ?? 100;
        const feeUsd = isNonNegNum(params.feeUsd)
          ? params.feeUsd
          : (volumeUsd * tierBps) / 10_000;
        const savedUsd = isNonNegNum(params.savedUsd)
          ? params.savedUsd
          : Math.max(0, (volumeUsd * (baseBps - tierBps)) / 10_000);
        await this.appendHistory({
          id: params.signature,
          mode: "live",
          side: params.side,
          mint: params.mint,
          symbol: meta.symbol,
          platform: params.platform,
          amountSol,
          tokens: px > 0 && volumeUsd > 0 ? volumeUsd / px : 0,
          priceUsd: px,
          volumeUsd,
          feeUsd,
          savedUsd,
          tierBps,
          ...(pnlSol !== undefined ? { pnlSol } : {}),
          ...(pnlPct !== undefined ? { pnlPct } : {}),
          signature: params.signature,
          timestamp: this.state.now(),
        });
      }
    });
  }
}
