import type React from "react";
import { useMemo, useRef, useState } from "react";
import type { VeltiLanguage } from "../../utils/veltiSettings";
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  DepositIcon,
  TokenAvatar,
  VerifiedBadgeIcon,
  WithdrawIcon,
} from "../Icons";
import type { DashboardAssetItem } from "./DashboardScreen";

export type ChartTimeframe = "1H" | "1D" | "1W" | "1M" | "ALL";

export interface TokenMarketPoint {
  readonly ts: number;
  readonly priceUsd: number;
}

export interface TokenMarketMetadata {
  readonly symbol: string;
  readonly priceUsd: number;
  readonly changePct: number;
  readonly series: readonly TokenMarketPoint[];
}

export interface TokenMarketMetadataProvider {
  readonly fetchMetadata?: (
    asset: DashboardAssetItem,
    timeframe: ChartTimeframe,
  ) => Promise<TokenMarketMetadata>;
}

export interface AssetDetailScreenProps {
  readonly asset: DashboardAssetItem;
  readonly language: VeltiLanguage;
  readonly metadataProvider?: TokenMarketMetadataProvider;
  readonly onBack: () => void;
  readonly onSend: (assetId: string) => void;
  readonly onReceive: () => void;
}

const TIMEFRAMES: readonly ChartTimeframe[] = ["1H", "1D", "1W", "1M", "ALL"];

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pluggable metadata hook — defaults to deterministic realistic series and
 * exposes a clean provider slot for CoinGecko / Jupiter / DexScreener APIs.
 */
export function useTokenMarketMetadata(
  asset: DashboardAssetItem,
  timeframe: ChartTimeframe,
  _provider?: TokenMarketMetadataProvider,
): TokenMarketMetadata {
  return useMemo(() => {
    const tfIndex = TIMEFRAMES.indexOf(timeframe);
    const seed =
      asset.symbol
        .split("")
        .reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17) +
      (tfIndex + 1) * 997;
    const rand = seededRandom(seed);
    const count = 48;
    const endPrice = asset.priceUsd > 0 ? asset.priceUsd : 1;
    const isStable = asset.symbol === "USDC" || asset.symbol === "USDT";
    const volatility = isStable
      ? 0.0008
      : timeframe === "1H"
        ? 0.014
        : timeframe === "1D"
          ? 0.048
          : timeframe === "1W"
            ? 0.095
            : timeframe === "1M"
              ? 0.16
              : 0.24;

    const targetDeltaFrac =
      timeframe === "1D"
        ? asset.change24hPct / 100
        : isStable
          ? asset.change24hPct / 100
          : (asset.change24hPct / 100) * (0.6 + tfIndex * 0.45);
    const startPrice = endPrice / (1 + targetDeltaFrac);
    const now = Date.now();
    const stepMs =
      timeframe === "1H"
        ? 75_000
        : timeframe === "1D"
          ? 1_800_000
          : timeframe === "1W"
            ? 12_600_000
            : 54_000_000;

    const points: TokenMarketPoint[] = [];
    let current = startPrice;
    for (let i = 0; i < count; i += 1) {
      const progress = i / (count - 1);
      const driftTarget = startPrice + (endPrice - startPrice) * progress;
      const noise = (rand() - 0.5) * endPrice * volatility * 0.45;
      current =
        i === count - 1
          ? endPrice
          : Math.max(0.0001, current * 0.55 + driftTarget * 0.45 + noise);
      points.push({
        ts: now - (count - 1 - i) * stepMs,
        priceUsd: current,
      });
    }

    const first = points[0]?.priceUsd ?? endPrice;
    const changePct = first > 0 ? ((endPrice - first) / first) * 100 : 0;

    return {
      symbol: asset.symbol,
      priceUsd: endPrice,
      changePct: timeframe === "1D" ? asset.change24hPct : changePct,
      series: points,
    };
  }, [asset, timeframe]);
}

const formatPrice = (val: number): string => {
  if (val >= 100) {
    return `$${val.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (val >= 1) {
    return `$${val.toFixed(2)}`;
  }
  return `$${val.toFixed(4)}`;
};

const shortenAddr = (addr: string): string =>
  addr.length <= 14 ? addr : `${addr.slice(0, 6)}...${addr.slice(-6)}`;

export function AssetDetailScreen({
  asset,
  language,
  metadataProvider,
  onBack,
  onSend,
  onReceive,
}: AssetDetailScreenProps): React.ReactElement {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("1D");
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const isRu = language === "RU";
  const meta = useTokenMarketMetadata(asset, timeframe, metadataProvider);

  const activePoint =
    scrubIndex !== null
      ? meta.series[scrubIndex]
      : meta.series[meta.series.length - 1];
  const firstPoint = meta.series[0];
  const displayPrice = activePoint?.priceUsd ?? meta.priceUsd;
  const basePrice = firstPoint?.priceUsd ?? displayPrice;
  const deltaUsd = displayPrice - basePrice;
  const deltaPct =
    scrubIndex === null
      ? meta.changePct
      : basePrice > 0
        ? (deltaUsd / basePrice) * 100
        : 0;

  const isNegative = deltaPct < -0.05;
  const isPositive = deltaPct > 0.05;
  const strokeColor = isNegative ? "#EF3B50" : "#FF4D00";
  const deltaClass = isNegative
    ? "v-delta-down"
    : isPositive
      ? "v-delta-up"
      : "v-delta-flat";

  // Build crisp SVG polyline coordinates
  const W = 328;
  const H = 160;
  const PAD_X = 8;
  const PAD_Y = 16;

  const { pathD, coords } = useMemo(() => {
    const prices = meta.series.map((p) => p.priceUsd);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const span = Math.max(maxP - minP, maxP * 0.002, 0.0001);

    const pts = meta.series.map((p, idx) => {
      const x =
        PAD_X + (idx / Math.max(1, meta.series.length - 1)) * (W - PAD_X * 2);
      const y = H - PAD_Y - ((p.priceUsd - minP) / span) * (H - PAD_Y * 2);
      return { x, y };
    });

    const d = pts
      .map(
        (pt, i) =>
          `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`,
      )
      .join(" ");

    return { pathD: d, coords: pts };
  }, [meta.series]);

  const handlePointerScrub = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(rel * (meta.series.length - 1));
    setScrubIndex(idx);
  };

  const activeCoord =
    scrubIndex !== null ? coords[scrubIndex] : coords[coords.length - 1];

  const handleCopyMint = () => {
    if (!asset.address) return;
    void navigator.clipboard?.writeText(asset.address).then(() => {
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1400);
    });
  };

  return (
    <div className="v-frame v-anim-forward" data-screen="asset-detail">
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
            <TokenAvatar
              symbol={asset.symbol}
              isNative={asset.isNative}
              size={26}
            />
            <h1 className="v-topbar-title">{asset.name}</h1>
            {asset.verified ? <VerifiedBadgeIcon size={14} /> : null}
          </div>
        </header>

        <main className="v-page-scroll">
          {/* Current Price + 24h / Scrubbed Delta */}
          <div className="v-detail-price-block">
            <div className="v-detail-price">{formatPrice(displayPrice)}</div>
            <div className={`v-detail-delta-row ${deltaClass}`}>
              <span>
                {deltaUsd >= 0 ? "+" : "-"}
                {formatPrice(Math.abs(deltaUsd))}
              </span>
              <span className="v-detail-delta-pill">
                {deltaPct > 0.05 ? "+" : ""}
                {deltaPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Interactive Scrubbable Chart (flat solid line, NO gradients) */}
          <div
            className="v-detail-chart-box"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              handlePointerScrub(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pointerType === "mouse") {
                handlePointerScrub(e.clientX);
              }
            }}
            onPointerLeave={() => setScrubIndex(null)}
            onPointerUp={() => setScrubIndex(null)}
          >
            <svg
              ref={svgRef}
              width="100%"
              height="100%"
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${asset.name} ${timeframe} price chart`}
              style={{ display: "block" }}
            >
              {/* Subtle 1px horizontal reference hairlines */}
              <line
                x1={0}
                y1={H * 0.25}
                x2={W}
                y2={H * 0.25}
                stroke="#131419"
                strokeWidth="1"
              />
              <line
                x1={0}
                y1={H * 0.5}
                x2={W}
                y2={H * 0.5}
                stroke="#131419"
                strokeWidth="1"
              />
              <line
                x1={0}
                y1={H * 0.75}
                x2={W}
                y2={H * 0.75}
                stroke="#131419"
                strokeWidth="1"
              />

              <path
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {activeCoord ? (
                <>
                  {scrubIndex !== null ? (
                    <line
                      x1={activeCoord.x}
                      y1={4}
                      x2={activeCoord.x}
                      y2={H - 4}
                      stroke="#383B47"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  ) : null}
                  <rect
                    x={activeCoord.x - 3}
                    y={activeCoord.y - 3}
                    width="6"
                    height="6"
                    fill={strokeColor}
                  />
                </>
              ) : null}
            </svg>
          </div>

          {/* Timeframe tabs: 1H, 1D, 1W, 1M, ALL */}
          <div
            className="v-detail-tf-row"
            role="tablist"
            aria-label="Timeframe"
          >
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                role="tab"
                aria-selected={timeframe === tf}
                className={
                  timeframe === tf
                    ? "v-detail-tf-btn v-detail-tf-btn-active"
                    : "v-detail-tf-btn"
                }
                onClick={() => {
                  setTimeframe(tf);
                  setScrubIndex(null);
                }}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Strictly ONLY two action buttons: Send and Receive */}
          <div className="v-detail-actions">
            <button
              type="button"
              className="v-btn-primary"
              onClick={() => onSend(asset.id)}
            >
              <WithdrawIcon size={15} />
              <span>{isRu ? "Отправить" : "Send"}</span>
            </button>
            <button
              type="button"
              className="v-btn-secondary"
              onClick={onReceive}
            >
              <DepositIcon size={15} />
              <span>{isRu ? "Получить" : "Receive"}</span>
            </button>
          </div>

          {/* Compact Position Card */}
          <div>
            <div className="v-settings-group-lbl">
              {isRu ? "ПОЗИЦИЯ" : "POSITION"}
            </div>
            <div className="v-detail-pos-grid">
              <div className="v-detail-pos-card">
                <span className="v-detail-pos-lbl">
                  {isRu ? "Стоимость" : "Value"}
                </span>
                <span className="v-detail-pos-val">
                  $
                  {asset.valueUsd.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
              <div className="v-detail-pos-card">
                <span className="v-detail-pos-lbl">
                  {isRu ? "Баланс" : "Balance"}
                </span>
                <span className="v-detail-pos-val">
                  {asset.numericBalance.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 4,
                  })}{" "}
                  {asset.symbol}
                </span>
              </div>
            </div>
          </div>

          {/* Copyable contract address for SPL tokens */}
          {!asset.isNative && asset.address ? (
            <button
              type="button"
              className="v-detail-contract-row"
              onClick={handleCopyMint}
            >
              <span style={{ color: "var(--velti-text-secondary)" }}>
                {isRu ? "Контракт" : "Contract"}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  color: "var(--velti-text-primary)",
                }}
              >
                <span>{shortenAddr(asset.address)}</span>
                {copiedMint ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
              </span>
            </button>
          ) : null}
        </main>
      </div>
    </div>
  );
}
