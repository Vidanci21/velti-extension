import type React from "react";
import { useMemo } from "react";
import type {
  ChainBalancesResponse,
  TokenBalanceItem,
  UserStatsResponse,
} from "../../../../../shared-contracts/api-types";
import {
  FEE_TIER_CONFIGS,
  type FeeTierConfig,
} from "../../../../../shared-contracts/constants";

function getTierForVolume(volumeUsd: number): FeeTierConfig {
  let active = FEE_TIER_CONFIGS[0]!;
  for (const tier of FEE_TIER_CONFIGS) {
    if (volumeUsd >= tier.minVolumeUsd) active = tier;
  }
  return active;
}

import { playMechanicalClick, unlockVeltiAudio } from "../../utils/soundEngine";
import type { OdometerTempo, VeltiLanguage } from "../../utils/veltiSettings";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DepositIcon,
  GearIcon,
  HistoryIcon,
  LockIcon,
  TokenAvatar,
  VerifiedBadgeIcon,
  WithdrawIcon,
} from "../Icons";
import { type BalanceCurrencyMode, OdometerBalance } from "../OdometerBalance";

export interface DashboardAssetItem {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly address?: string;
  readonly isNative: boolean;
  readonly uiBalance: string;
  readonly numericBalance: number;
  readonly priceUsd: number;
  readonly valueUsd: number;
  readonly change24hPct: number;
  readonly verified: boolean;
}

export interface DashboardScreenProps {
  readonly publicKey: string;
  readonly balances: ChainBalancesResponse | null;
  readonly stats: UserStatsResponse | null;
  readonly copiedAddress: boolean;
  readonly currencyMode: BalanceCurrencyMode;
  readonly odometerTempo: OdometerTempo;
  readonly soundEffects: boolean;
  readonly language: VeltiLanguage;
  readonly errorMsg: string | null;
  readonly noticeMsg: string | null;
  readonly activeTabLabel?: string | null;
  readonly hudOpen?: boolean;
  readonly hudBusy?: boolean;
  readonly onToggleHud?: () => void;
  readonly onToggleCurrency: () => void;
  readonly onCopyAddress: () => void;
  readonly onLock: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenDeposit: () => void;
  readonly onOpenWithdraw: (assetId?: string) => void;
  readonly onOpenHistory: () => void;
  readonly onOpenFeeTier: () => void;
  readonly onSelectAsset: (asset: DashboardAssetItem) => void;
}

const VERNIER_TICKS = Array.from({ length: 28 }, (_, i) => i);

const shortenTight = (addr: string): string =>
  addr.length <= 10 ? addr : `${addr.slice(0, 4)}...${addr.slice(-4)}`;

const formatUsd = (val: number): string =>
  `$${val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatBalanceDisplay = (item: DashboardAssetItem): string => {
  const num = item.numericBalance;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: num >= 1000 ? 0 : 2,
    maximumFractionDigits: num < 1 && num > 0 ? 4 : 2,
  });
  return `${formatted} ${item.symbol}`;
};

const formatDelta = (pct: number): string => {
  if (Math.abs(pct) < 0.05) return "0.0%";
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
};

function mapTokenItem(item: TokenBalanceItem): DashboardAssetItem {
  const sym = item.symbol.toUpperCase();
  const numericBalance = Number.parseFloat(item.uiBalance) || 0;
  const valueUsd = item.valueUsd ?? 0;
  const priceUsd =
    item.priceUsd ??
    (numericBalance > 0
      ? valueUsd / numericBalance
      : sym === "USDC" || sym === "USDT"
        ? 1
        : 0);
  const displayName =
    sym === "SOL"
      ? "Solana"
      : sym === "USDC"
        ? "USDC"
        : sym === "USDT"
          ? "USDT"
          : item.name;
  return {
    id: item.isNative ? "native" : (item.address ?? sym),
    symbol: sym,
    name: displayName,
    address: item.address ?? undefined,
    isNative: item.isNative,
    uiBalance: item.uiBalance,
    numericBalance,
    priceUsd,
    valueUsd,
    change24hPct: 0,
    verified: sym === "SOL" || sym === "USDC" || sym === "USDT",
  };
}

export function DashboardScreen({
  publicKey,
  balances,
  stats,
  copiedAddress,
  currencyMode,
  odometerTempo,
  soundEffects,
  language,
  errorMsg,
  noticeMsg,
  activeTabLabel = null,
  hudOpen = false,
  hudBusy = false,
  onToggleHud,
  onToggleCurrency,
  onCopyAddress,
  onLock,
  onOpenSettings,
  onOpenDeposit,
  onOpenWithdraw,
  onOpenHistory,
  onOpenFeeTier,
  onSelectAsset,
}: DashboardScreenProps): React.ReactElement {
  const assets = useMemo<readonly DashboardAssetItem[]>(() => {
    if (!balances || balances.balances.length === 0) {
      return [];
    }
    return balances.balances.map(mapTokenItem);
  }, [balances]);

  const solAsset = assets.find((a) => a.isNative || a.symbol === "SOL");
  const solPriceUsd = solAsset && solAsset.priceUsd > 0 ? solAsset.priceUsd : 0;

  const totalUsd = useMemo(() => {
    if (balances && typeof balances.totalUsd === "number") {
      return balances.totalUsd;
    }
    return assets.reduce((sum, item) => sum + item.valueUsd, 0);
  }, [balances, assets]);

  const totalInSol = useMemo(() => {
    if (balances && solAsset && assets.length === 1) {
      return solAsset.numericBalance;
    }
    return solPriceUsd > 0
      ? totalUsd / solPriceUsd
      : (solAsset?.numericBalance ?? 0);
  }, [balances, solAsset, assets.length, solPriceUsd, totalUsd]);

  // Tier progress & saved calculations
  const volumeUsd = stats?.cumulativeVolumeUsd ?? 0;
  const activeTier = stats?.currentTier ?? getTierForVolume(volumeUsd);
  const feeBps = activeTier.bps;
  const feePctStr = `${(feeBps / 100).toFixed(2)}%`;
  const savedUsd =
    stats?.totalSavedUsd ??
    Number(((volumeUsd * (100 - feeBps)) / 10_000).toFixed(2));
  const whaleVolume =
    FEE_TIER_CONFIGS[FEE_TIER_CONFIGS.length - 1]?.minVolumeUsd ?? 100_000;
  const progressRatio =
    volumeUsd > 0 ? Math.max(0.08, Math.min(1, volumeUsd / whaleVolume)) : 0;
  const litVernierCount = Math.round(progressRatio * VERNIER_TICKS.length);

  const isRu = language === "RU";

  const withClick = (fn: () => void) => () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    fn();
  };

  return (
    <div className="v-frame" data-screen="dashboard">
      <div className="v-shell">
        {/* Top Bar: Wallet chip left, Lock + 6-tooth Gear right */}
        <header className="v-topbar">
          <div className="v-topbar-left">
            <button
              type="button"
              className="v-wallet-chip"
              onClick={withClick(onCopyAddress)}
              aria-label="Copy Solana address"
              title={publicKey}
            >
              <span className="v-wallet-dot" aria-hidden="true" />
              <span className="tabular">{shortenTight(publicKey)}</span>
              <span className="v-wallet-copy-icon">
                {copiedAddress ? (
                  <CheckIcon size={13} />
                ) : (
                  <CopyIcon size={13} />
                )}
              </span>
            </button>
          </div>

          <div className="v-topbar-right">
            {onToggleHud ? (
              <button
                type="button"
                className={
                  hudOpen
                    ? "v-hud-btn v-hud-btn-active"
                    : activeTabLabel
                      ? "v-hud-btn v-hud-btn-ready"
                      : "v-hud-btn"
                }
                disabled={hudBusy}
                onClick={withClick(onToggleHud)}
                aria-label={hudOpen ? "Hide HUD" : "Open HUD"}
                aria-pressed={hudOpen}
                title={
                  activeTabLabel
                    ? `${hudOpen ? "Hide" : "Open"} Velti HUD (${activeTabLabel})`
                    : isRu
                      ? "Открыть Velti HUD на торговом терминале"
                      : "Launch Velti HUD on a trading terminal"
                }
              >
                <span className="v-hud-dot" aria-hidden="true" />
                <span>HUD</span>
              </button>
            ) : null}
            <button
              type="button"
              className="v-icon-btn"
              onClick={withClick(onLock)}
              aria-label="Lock"
              title={isRu ? "Заблокировать" : "Lock Vault"}
            >
              <LockIcon size={15} />
            </button>
            <button
              type="button"
              className="v-icon-btn"
              onClick={withClick(onOpenSettings)}
              aria-label="Settings"
              title={isRu ? "Настройки" : "Settings"}
            >
              <GearIcon size={15} />
            </button>
          </div>
        </header>

        <main className="v-dash-body">
          {/* Mechanical Odometer Balance — clean empty space below */}
          <OdometerBalance
            usdValue={totalUsd}
            solValue={totalInSol}
            currency={currencyMode}
            tempo={odometerTempo}
            soundEffects={soundEffects}
            onToggleCurrency={onToggleCurrency}
          />

          {/* Asymmetric Action Console: 1.35fr 1fr 48px */}
          <div className="v-action-console">
            <button
              type="button"
              className="v-btn-primary"
              onClick={withClick(onOpenDeposit)}
            >
              <DepositIcon size={15} />
              <span>{isRu ? "Пополнить" : "Deposit"}</span>
            </button>
            <button
              type="button"
              className="v-btn-secondary"
              onClick={withClick(() => onOpenWithdraw())}
            >
              <WithdrawIcon size={15} />
              <span>{isRu ? "Вывести" : "Withdraw"}</span>
            </button>
            <button
              type="button"
              className="v-btn-secondary v-history-btn"
              onClick={withClick(onOpenHistory)}
              aria-label="History"
              title={isRu ? "История сделок" : "Trade History"}
            >
              <HistoryIcon size={16} />
            </button>
          </div>

          {/* Always-Collapsed Fee Tier Bar (42px tall -> opens 03a · Fee Tier) */}
          <button
            type="button"
            className="v-tier-bar"
            onClick={withClick(onOpenFeeTier)}
            aria-label={`Fee tier ${feePctStr}, saved ${formatUsd(savedUsd)}`}
            data-testid="velti-fee-tier-bar"
          >
            <span className="v-tier-bar-rate">{feePctStr}</span>

            <span className="v-tier-vernier" aria-hidden="true">
              {VERNIER_TICKS.map((idx) => (
                <span
                  key={idx}
                  className={
                    idx < litVernierCount
                      ? "v-tier-vernier-tick v-tier-vernier-tick-lit"
                      : "v-tier-vernier-tick"
                  }
                />
              ))}
            </span>

            <span className="v-tier-bar-saved">
              <span className="v-tier-bar-saved-lbl">
                {isRu ? "Сэконом." : "Saved"}
              </span>
              <span className="v-tier-bar-saved-val">
                {formatUsd(savedUsd)}
              </span>
              <span className="v-tier-bar-chev">
                <ChevronRightIcon size={12} />
              </span>
            </span>
          </button>

          {errorMsg ? (
            <div className="v-error-box" role="alert">
              {errorMsg}
            </div>
          ) : null}

          {noticeMsg ? (
            <div className="v-status-toast" role="status">
              {noticeMsg}
            </div>
          ) : null}

          {/* Phantom-Style Asset List (flex: 1; overflow-y: auto) */}
          <section className="v-asset-list" aria-label="Token balances">
            {assets.map((asset) => {
              const displayValue =
                currencyMode === "USD"
                  ? formatUsd(asset.valueUsd)
                  : asset.isNative
                    ? `${asset.numericBalance.toFixed(2)} SOL`
                    : solPriceUsd > 0
                      ? `${(asset.valueUsd / solPriceUsd).toFixed(2)} SOL`
                      : "0.00 SOL";
              const deltaClass =
                asset.change24hPct > 0.05
                  ? "v-delta-up"
                  : asset.change24hPct < -0.05
                    ? "v-delta-down"
                    : "v-delta-flat";

              return (
                <button
                  key={asset.id}
                  type="button"
                  className="v-asset-card"
                  onClick={withClick(() => onSelectAsset(asset))}
                >
                  <div className="v-asset-left">
                    <TokenAvatar
                      symbol={asset.symbol}
                      isNative={asset.isNative}
                      size={38}
                    />
                    <div className="v-asset-meta">
                      <span className="v-asset-title-row">
                        <span className="v-asset-name">{asset.name}</span>
                        {asset.verified ? (
                          <VerifiedBadgeIcon size={14} />
                        ) : null}
                      </span>
                      <span className="v-asset-bal">
                        {formatBalanceDisplay(asset)}
                      </span>
                    </div>
                  </div>

                  <div className="v-asset-right">
                    <span className="v-asset-val">{displayValue}</span>
                    <span className={`v-asset-delta ${deltaClass}`}>
                      {formatDelta(asset.change24hPct)}
                    </span>
                  </div>
                </button>
              );
            })}
          </section>
        </main>
      </div>
    </div>
  );
}
