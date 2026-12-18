import type React from "react";
import type { UserStatsResponse } from "../../../../../shared-contracts/api-types";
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

import type { VeltiLanguage } from "../../utils/veltiSettings";
import { ArrowLeftIcon } from "../Icons";

export interface FeeTierScreenProps {
  readonly stats: UserStatsResponse | null;
  readonly language: VeltiLanguage;
  readonly paperEnabled?: boolean;
  readonly onSwitchToLive?: () => void;
  readonly onBack: () => void;
}

const GAUGE_TICKS = Array.from({ length: 26 }, (_, i) => i);

const formatUsdWhole = (val: number): string =>
  `$${Math.round(val).toLocaleString("en-US")}`;

const formatUsdExact = (val: number): string =>
  `$${val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatCompactThreshold = (val: number): string => {
  if (val === 0) return "$0";
  if (val >= 1000) return `$${val / 1000}k`;
  return `$${val}`;
};

export function FeeTierScreen({
  stats,
  language,
  paperEnabled = false,
  onSwitchToLive,
  onBack,
}: FeeTierScreenProps): React.ReactElement {
  const isRu = language === "RU";
  const volumeUsd = stats?.cumulativeVolumeUsd ?? 0;
  const activeTier = stats?.currentTier ?? getTierForVolume(volumeUsd);
  const feeBps = activeTier.bps;
  const feePct = `${(feeBps / 100).toFixed(2)}%`;

  const savedUsd =
    stats?.totalSavedUsd ??
    Number(((volumeUsd * (100 - feeBps)) / 10_000).toFixed(2));

  const whaleTier = FEE_TIER_CONFIGS[FEE_TIER_CONFIGS.length - 1];
  const whaleMin = whaleTier?.minVolumeUsd ?? 100_000;
  const nextTier =
    FEE_TIER_CONFIGS.find((t) => t.minVolumeUsd > volumeUsd) ?? null;

  const ratio =
    nextTier === null
      ? 1
      : volumeUsd > 0
        ? Math.max(0.08, Math.min(1, volumeUsd / whaleMin))
        : 0;
  const litTicks =
    volumeUsd > 0 ? Math.max(1, Math.round(ratio * GAUGE_TICKS.length)) : 0;

  const remainingToNext = nextTier
    ? Math.max(0, nextTier.minVolumeUsd - volumeUsd)
    : 0;
  const remainingLabel = nextTier
    ? `$${(remainingToNext / 1000).toFixed(1)}k ${isRu ? "до" : "to"} ${(nextTier.bps / 100).toFixed(2)}%`
    : isRu
      ? "Макс. уровень 0.30%"
      : "Max tier 0.30%";

  const tierDisplayNames: Readonly<Record<string, string>> = {
    STARTER_65: "Starter",
    TRADER_45: "Active",
    WHALE_30: "Whale",
  };

  return (
    <div className="v-frame v-anim-forward" data-screen="fee-tier">
      <div className="v-shell">
        <header className="v-topbar">
          <div className="v-topbar-left">
            <button
              type="button"
              className="v-back-btn"
              onClick={onBack}
              aria-label="Back to dashboard"
            >
              <ArrowLeftIcon size={17} />
            </button>
            <h1 className="v-topbar-title">
              {isRu ? "Уровень комиссии" : "Fee Tier"}
            </h1>
          </div>
        </header>

        <main className="v-page-scroll">
          {/* Hero Rate — plain straight text, NO strikethrough 1.00%, NO tilted badge */}
          <div>
            <div className="v-fee-hero-lbl">
              {isRu ? "Текущая ставка" : "Active Rate"}
            </div>
            <div className="v-fee-hero-rate">{feePct}</div>
          </div>

          {/* 2-Column Metric Cards: Saved FIRST & visually emphasized */}
          <div className="v-fee-metrics">
            <div className="v-fee-metric-card v-fee-metric-saved">
              <span className="v-fee-metric-lbl">
                {isRu ? "Сэкономлено" : "Saved"}
              </span>
              <span className="v-fee-metric-val">
                {formatUsdExact(savedUsd)}
              </span>
            </div>

            <div className="v-fee-metric-card">
              <span className="v-fee-metric-lbl">
                {isRu ? "Объём" : "Volume"}
              </span>
              <span className="v-fee-metric-val">
                {formatUsdWhole(volumeUsd)}
              </span>
            </div>
          </div>

          {paperEnabled ? (
            <div className="v-paper-cta" data-testid="paper-savings-banner">
              <div className="v-paper-cta-copy">
                <div className="v-paper-cta-title">
                  {isRu ? "Экономия в Paper Trading" : "Paper Trading Savings"}
                </div>
                <div className="v-paper-cta-sub">
                  {savedUsd > 0
                    ? isRu
                      ? `Вы бы сэкономили ${formatUsdExact(savedUsd)} на комиссиях против стандартных терминалов (0.95%–1.00%).`
                      : `You would have saved ${formatUsdExact(savedUsd)} in fees vs standard 0.95%–1.00% terminals.`
                    : isRu
                      ? "Торгуйте в Paper-режиме — здесь считается реальная экономия на комиссиях Velti."
                      : "Trade in Paper Mode to see your real Velti fee savings vs 0.95%–1.00% terminals."}
                </div>
              </div>
              {onSwitchToLive ? (
                <button
                  type="button"
                  className="v-btn-compact-orange"
                  onClick={onSwitchToLive}
                >
                  {isRu ? "Перейти в Live" : "Switch to Live"}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Full-width 26-tick segmented progress gauge */}
          <div className="v-fee-gauge-block">
            <div
              className="v-fee-gauge"
              role="progressbar"
              aria-valuenow={Math.round(ratio * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              {GAUGE_TICKS.map((idx) => (
                <span
                  key={idx}
                  className={
                    idx < litTicks
                      ? "v-fee-gauge-tick v-fee-gauge-tick-lit"
                      : "v-fee-gauge-tick"
                  }
                />
              ))}
            </div>

            <div className="v-fee-gauge-meta">
              <span style={{ color: "var(--velti-text-secondary)" }}>
                {formatUsdWhole(volumeUsd)}
              </span>
              <span
                style={{ color: "var(--velti-text-primary)", fontWeight: 500 }}
              >
                {remainingLabel}
              </span>
            </div>
          </div>

          {/* 3 Stacked Tier Cards — floor strictly 0.30% */}
          <div className="v-fee-tiers">
            {FEE_TIER_CONFIGS.map((tier) => {
              const isActive = tier.code === activeTier.code;
              const shortName = tierDisplayNames[tier.code] ?? tier.label;
              const rateStr = `${(tier.bps / 100).toFixed(2)}%`;

              return (
                <div
                  key={tier.code}
                  className={
                    isActive
                      ? "v-fee-tier-card v-fee-tier-card-active"
                      : "v-fee-tier-card"
                  }
                  data-active={isActive ? "true" : "false"}
                >
                  <div>
                    <div className="v-fee-tier-name-row">
                      {isActive ? (
                        <span className="v-wallet-dot" aria-hidden="true" />
                      ) : null}
                      <span className="v-fee-tier-name">{shortName}</span>
                    </div>
                    <div className="v-fee-tier-sub">
                      {formatCompactThreshold(tier.minVolumeUsd)}
                    </div>
                  </div>
                  <span className="v-fee-tier-pct">{rateStr}</span>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
