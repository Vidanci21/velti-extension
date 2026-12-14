import type React from "react";
import { useEffect, useRef } from "react";

export type ChartHoverMode = "idle" | "breakout" | "reclaim";

export interface ChartGridBackgroundProps {
  readonly visible: boolean;
  readonly reducedMotion: boolean;
  readonly replayKey: number;
  readonly hoverMode?: ChartHoverMode;
  readonly dimmed?: boolean;
}

interface Dot {
  readonly gx: number;
  readonly gy: number;
  readonly isAccent: boolean;
  readonly jitter: number;
}

interface Candle {
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  isImpulse?: boolean;
  isRetrace?: boolean;
}

type MarketRegime = "accumulation" | "pump" | "dump" | "reversion";

const DEFAULT_WIDTH = 360;
const DEFAULT_HEIGHT = 600;

const GRID_STEP = 36;
const SPACING = 18;
const BASE_R = 1.15;

const ANCHOR_PRICE = 73.0;
const PRICE_MIN = 58.0;
const PRICE_MAX = 96.0;
const CANDLE_COUNT = 28;
const REVEAL_DURATION_MS = 850;
const IDLE_TICK_MS = 190;
const ACTIVE_TICK_MS = 95;
const IDLE_CANDLE_MS = 1650;
const ACTIVE_CANDLE_MS = 340;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampPrice(p: number): number {
  return Math.max(PRICE_MIN + 1.5, Math.min(PRICE_MAX - 1.5, p));
}

function priceToY(
  price: number,
  chartTop: number,
  chartBottom: number,
): number {
  const ratio = (price - PRICE_MIN) / (PRICE_MAX - PRICE_MIN);
  return chartBottom - ratio * (chartBottom - chartTop);
}

function createInitialCandles(): Candle[] {
  // Continuous OHLC-chained memecoin chop with volatile wicks & right breakout tilt
  const closes: readonly number[] = [
    68.4, 69.1, 68.5, 69.4, 73.8, 76.2, 71.4, 67.6, 71.2, 70.6, 71.5, 70.9,
    70.2, 71.1, 68.1, 73.4, 76.5, 72.1, 70.4, 72.3, 71.8, 72.6, 71.9, 75.8,
    72.0, 73.2, 72.7, 73.4,
  ];
  const rand = mulberry32(7301);
  const out: Candle[] = [];
  let prevClose = 68.0;
  for (let i = 0; i < closes.length; i += 1) {
    const open = prevClose;
    const close = closes[i] ?? open;
    const spread = Math.abs(close - open);
    const wickUp = 0.6 + rand() * (1.4 + spread * 0.45);
    const wickDown = 0.6 + rand() * (1.4 + spread * 0.45);
    const high = Number(clampPrice(Math.max(open, close) + wickUp).toFixed(2));
    const low = Number(clampPrice(Math.min(open, close) - wickDown).toFixed(2));
    const volume = Math.min(1, 0.2 + spread * 0.14 + rand() * 0.35);
    out.push({ open, close, high, low, volume });
    prevClose = close;
  }
  return out;
}

function drawDotBucket(
  ctx: CanvasRenderingContext2D,
  arr: readonly number[],
  color: string,
): void {
  if (arr.length === 0) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i] ?? 0;
    const y = arr[i + 1] ?? 0;
    const r = arr[i + 2] ?? 1;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
}

export function ChartGridBackground({
  visible,
  reducedMotion,
  replayKey,
  hoverMode = "idle",
  dimmed = false,
}: ChartGridBackgroundProps): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverModeRef = useRef<ChartHoverMode>(hoverMode);
  const dimmedRef = useRef<boolean>(dimmed);

  useEffect(() => {
    hoverModeRef.current = hoverMode;
  }, [hoverMode]);

  useEffect(() => {
    dimmedRef.current = dimmed;
  }, [dimmed]);

  useEffect(() => {
    if (replayKey < 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = Math.max(
      DEFAULT_WIDTH,
      Math.round(canvas.clientWidth || DEFAULT_WIDTH),
    );
    let height = Math.max(
      DEFAULT_HEIGHT,
      Math.round(canvas.clientHeight || DEFAULT_HEIGHT),
    );
    let dots: Dot[] = [];

    const buildDots = (w: number, h: number): Dot[] => {
      const cols = Math.ceil(w / SPACING) + 4;
      const rows = Math.ceil(h / SPACING) + 4;
      const dotRand = mulberry32(42069);
      const nextDots: Dot[] = [];
      for (let r = -2; r < rows; r += 1) {
        for (let c = -2; c < cols; c += 1) {
          nextDots.push({
            gx: c * SPACING,
            gy: r * SPACING,
            isAccent: dotRand() < 0.065,
            jitter: (dotRand() - 0.5) * 0.2,
          });
        }
      }
      return nextDots;
    };

    const syncCanvasSize = () => {
      const nextW = Math.max(
        DEFAULT_WIDTH,
        Math.round(canvas.clientWidth || DEFAULT_WIDTH),
      );
      const nextH = Math.max(
        DEFAULT_HEIGHT,
        Math.round(canvas.clientHeight || DEFAULT_HEIGHT),
      );
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = nextW;
      height = nextH;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = buildDots(width, height);
    };

    syncCanvasSize();

    const candles = createInitialCandles();
    const chartRand = mulberry32(7373 + replayKey * 73);
    let regime: MarketRegime = "accumulation";
    let regimeCandlesLeft = 3;
    let reclaimPhase = 0;
    let retracing = false;
    let prevMode: ChartHoverMode = hoverModeRef.current;

    let time = 0;
    let lastTs = 0;
    let startTs: number | null = null;
    let lastTickTs = 0;
    let lastCandleTs = 0;
    let rafId = 0;

    const pickNextRegime = (currentPrice: number): void => {
      const dist = currentPrice - ANCHOR_PRICE;
      if (Math.abs(dist) > 5.5) {
        regime = "reversion";
        regimeCandlesLeft = 1 + Math.floor(chartRand() * 2);
        return;
      }
      if (regime === "accumulation") {
        regime = chartRand() < 0.54 ? "pump" : "dump";
        regimeCandlesLeft = 1 + Math.floor(chartRand() * 2);
      } else if (regime === "pump") {
        regime = chartRand() < 0.62 ? "dump" : "reversion";
        regimeCandlesLeft = 1 + Math.floor(chartRand() * 2);
      } else if (regime === "dump") {
        regime = "reversion";
        regimeCandlesLeft = 1 + Math.floor(chartRand() * 2);
      } else {
        regime = "accumulation";
        regimeCandlesLeft = 3 + Math.floor(chartRand() * 4);
      }
    };

    const tickLiveCandle = (mode: ChartHoverMode): void => {
      const live = candles[candles.length - 1];
      if (!live) return;

      let delta = 0;
      if (mode === "breakout") {
        const target = 90.5;
        delta = (target - live.close) * 0.22 + (chartRand() - 0.15) * 1.4;
      } else if (mode === "reclaim") {
        const target = reclaimPhase < 2 ? 64.5 : 80.5;
        delta = (target - live.close) * 0.25 + (chartRand() - 0.45) * 1.3;
      } else if (retracing) {
        const dist = ANCHOR_PRICE - live.close;
        delta = dist * 0.28 + (chartRand() - 0.68) * 1.3;
        if (Math.abs(dist) < 2.2) retracing = false;
      } else {
        const dist = ANCHOR_PRICE - live.close;
        if (regime === "accumulation") {
          delta = (chartRand() - 0.5) * 1.05 + dist * 0.22;
        } else if (regime === "pump") {
          delta = (chartRand() - 0.24) * 2.8 + dist * 0.04;
        } else if (regime === "dump") {
          delta = (chartRand() - 0.76) * 2.8 + dist * 0.04;
        } else {
          delta = dist * 0.32 + (chartRand() - 0.5) * 1.2;
        }
      }

      const nextClose = clampPrice(live.close + delta);
      const wickSpike = chartRand() < 0.22 ? (chartRand() - 0.5) * 2.4 : 0;

      live.close = Number(nextClose.toFixed(2));
      live.high = Number(
        clampPrice(
          Math.max(live.high, live.close, live.close + Math.max(0, wickSpike)),
        ).toFixed(2),
      );
      live.low = Number(
        clampPrice(
          Math.min(live.low, live.close, live.close + Math.min(0, wickSpike)),
        ).toFixed(2),
      );
      live.volume = Math.min(
        1,
        Math.max(live.volume, Math.abs(live.close - live.open) * 0.18 + 0.22),
      );
    };

    const spawnNextCandle = (mode: ChartHoverMode): void => {
      const prev = candles[candles.length - 1];
      if (!prev) return;
      const open = prev.close;
      let close = open;
      let isImpulse = false;
      let isRetrace = false;

      if (mode === "breakout") {
        isImpulse = true;
        const room = Math.max(0.8, 92.2 - open);
        const jump = Math.min(room, 1.8 + chartRand() * 3.4);
        close = Number(clampPrice(open + jump).toFixed(2));
      } else if (mode === "reclaim") {
        reclaimPhase += 1;
        if (reclaimPhase <= 2) {
          close = Number(
            clampPrice(open - (2.2 + chartRand() * 2.4)).toFixed(2),
          );
          isRetrace = true;
        } else {
          const jump = 2.0 + chartRand() * 3.2;
          close = Number(clampPrice(Math.min(82.5, open + jump)).toFixed(2));
          isImpulse = true;
        }
      } else if (retracing) {
        isRetrace = true;
        const step = (ANCHOR_PRICE - open) * 0.42 - chartRand() * 1.4;
        close = Number(clampPrice(open + step).toFixed(2));
        if (Math.abs(close - ANCHOR_PRICE) < 2.2) {
          retracing = false;
        }
      } else {
        regimeCandlesLeft -= 1;
        if (regimeCandlesLeft <= 0) pickNextRegime(open);
        let jump = 0;
        if (regime === "pump") {
          jump = 1.5 + chartRand() * 3.0;
        } else if (regime === "dump") {
          jump = -(1.5 + chartRand() * 3.0);
        } else if (regime === "reversion") {
          jump = (ANCHOR_PRICE - open) * (0.42 + chartRand() * 0.3);
        } else {
          jump = (ANCHOR_PRICE - open) * 0.24 + (chartRand() - 0.5) * 0.9;
        }
        close = Number(clampPrice(open + jump).toFixed(2));
      }

      const wickUp = 0.4 + chartRand() * (isImpulse ? 2.1 : 1.4);
      const wickDown = 0.4 + chartRand() * (isRetrace ? 2.2 : 1.4);
      const volume = Math.min(
        1,
        0.24 + Math.abs(close - open) * 0.16 + (isImpulse ? 0.3 : 0),
      );

      candles.shift();
      candles.push({
        open,
        close,
        high: Number(clampPrice(Math.max(open, close) + wickUp).toFixed(2)),
        low: Number(clampPrice(Math.min(open, close) - wickDown).toFixed(2)),
        volume,
        isImpulse,
        isRetrace,
      });
    };

    const drawFrame = (dt: number, progress: number): void => {
      const mode = hoverModeRef.current;
      const isDimmed = dimmedRef.current;

      if (mode !== prevMode) {
        if (prevMode !== "idle" && mode === "idle") {
          retracing = true;
        }
        if (mode === "reclaim") {
          reclaimPhase = 0;
          retracing = false;
        }
        if (mode === "breakout") {
          retracing = false;
        }
        prevMode = mode;
      }

      if (!reducedMotion) {
        time += dt * (mode === "idle" ? 1.05 : 1.65);
      }

      const chartLeft = 14;
      const chartRight = Math.max(chartLeft + 220, width - 64);
      const chartTop = Math.round(height * 0.19);
      const chartBottom = Math.round(height * 0.72);
      const volBottom = Math.round(height * 0.77);
      const volMaxH = 26;

      ctx.fillStyle = "#0A0A0A";
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = "#131419";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = GRID_STEP; gx < width; gx += GRID_STEP) {
        ctx.moveTo(gx + 0.5, 0);
        ctx.lineTo(gx + 0.5, height);
      }
      for (let gy = GRID_STEP; gy < height; gy += GRID_STEP) {
        ctx.moveTo(0, gy + 0.5);
        ctx.lineTo(width, gy + 0.5);
      }
      ctx.stroke();

      const layerAlpha = isDimmed ? 0.48 : 1;

      const dimGray: number[] = [];
      const brightGray: number[] = [];
      const accentDots: number[] = [];

      for (let i = 0; i < dots.length; i += 1) {
        const d = dots[i];
        if (!d) continue;
        const w1 = Math.sin(d.gx * 0.0085 + d.gy * 0.0058 + time);
        const w2 = Math.cos(d.gx * 0.0054 - d.gy * 0.0095 - time * 0.72);
        const ridge = (w1 * 0.62 + w2 * 0.38) * 0.5 + 0.5;
        if (!d.isAccent && ridge < 0.18) continue;

        const x = d.gx + w2 * 8 + Math.sin(d.gy * 0.015 + time * 0.55) * 3.5;
        const y = d.gy + w1 * 13 + Math.cos(d.gx * 0.01 - time * 0.42) * 5;
        const r = Math.min(2.0, BASE_R + d.jitter + (ridge > 0.68 ? 0.16 : 0));

        if (d.isAccent) {
          accentDots.push(x, y, r);
        } else if (ridge > 0.52) {
          brightGray.push(x, y, r);
        } else {
          dimGray.push(x, y, r);
        }
      }

      ctx.save();
      ctx.globalAlpha = layerAlpha;
      drawDotBucket(ctx, dimGray, "#2C2F38");
      drawDotBucket(ctx, brightGray, "#3B3F4C");
      drawDotBucket(ctx, accentDots, "#FF4D00");

      const stepX = (chartRight - chartLeft) / Math.max(1, CANDLE_COUNT - 1);
      const bodyWidth = 5;
      const visibleFloat = Math.max(0, Math.min(1, progress)) * candles.length;
      const visibleCount = Math.min(candles.length, Math.ceil(visibleFloat));

      let athPrice = 0;
      for (let i = 0; i < visibleCount; i += 1) {
        const c = candles[i];
        if (c && c.high > athPrice) athPrice = c.high;
      }

      for (let i = 0; i < visibleCount; i += 1) {
        const candle = candles[i];
        if (!candle) continue;

        const candleAlpha =
          Math.min(1, Math.max(0, visibleFloat - i)) * (isDimmed ? 0.55 : 0.88);
        const x = Math.round(chartLeft + i * stepX) + 0.5;
        const yHigh =
          Math.round(priceToY(candle.high, chartTop, chartBottom)) + 0.5;
        const yLow =
          Math.round(priceToY(candle.low, chartTop, chartBottom)) + 0.5;
        const yOpen = priceToY(candle.open, chartTop, chartBottom);
        const yClose = priceToY(candle.close, chartTop, chartBottom);
        const bodyTop = Math.round(Math.min(yOpen, yClose));
        const bodyHeight = Math.max(2, Math.round(Math.abs(yClose - yOpen)));
        const isUp = candle.close >= candle.open;
        const bx = Math.round(x - bodyWidth / 2);

        ctx.save();
        ctx.globalAlpha = candleAlpha;

        const volH = Math.max(2, Math.round(candle.volume * volMaxH));
        ctx.fillStyle =
          candle.isImpulse && isUp
            ? "#3D2016"
            : candle.isRetrace && !isUp
              ? "#2E1515"
              : "#181A22";
        ctx.fillRect(bx, volBottom - volH, bodyWidth, volH);

        ctx.strokeStyle = candle.isRetrace && !isUp ? "#5A2424" : "#343947";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        if (candle.isRetrace && !isUp) {
          ctx.fillStyle = "#3A1717";
          ctx.strokeStyle = "#8C2C2C";
        } else if (isUp) {
          ctx.fillStyle = "#2B2F3B";
          ctx.strokeStyle = candle.isImpulse ? "#5C4338" : "#3E4354";
        } else {
          ctx.fillStyle = "#1E212A";
          ctx.strokeStyle = "#2F3340";
        }
        ctx.fillRect(bx, bodyTop, bodyWidth, bodyHeight);
        ctx.strokeRect(bx + 0.5, bodyTop + 0.5, bodyWidth - 1, bodyHeight - 1);

        ctx.restore();
      }

      const lastCandle = candles[candles.length - 1];
      if (visibleCount === candles.length && lastCandle) {
        const markerAlpha =
          Math.min(1, Math.max(0, visibleFloat - (candles.length - 1))) *
          (isDimmed ? 0.55 : 1);
        const closeY = Math.round(
          priceToY(lastCandle.close, chartTop, chartBottom),
        );
        const lastX = Math.round(chartLeft + (candles.length - 1) * stepX);

        ctx.save();
        ctx.globalAlpha = markerAlpha;

        if (mode === "breakout" && !isDimmed) {
          const athY =
            Math.round(
              priceToY(Math.max(athPrice, 84.5), chartTop, chartBottom),
            ) + 0.5;
          ctx.strokeStyle = "#4A2414";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(chartLeft, athY);
          ctx.lineTo(width - 12, athY);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = "#FF4D00";
          ctx.font = '600 9px "Inter", -apple-system, sans-serif';
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          ctx.fillText("ATH", chartLeft, athY - 3);

          ctx.strokeStyle = "#FF4D00";
          ctx.beginPath();
          ctx.moveTo(lastX + 7, closeY - 7);
          ctx.lineTo(lastX + 7, closeY + 7);
          ctx.moveTo(lastX, closeY);
          ctx.lineTo(lastX + 14, closeY);
          ctx.stroke();

          ctx.fillStyle = "#FF4D00";
          ctx.textAlign = "right";
          ctx.fillText("BREAKOUT", width - 12, closeY - 14);
        } else if (mode === "reclaim" && !isDimmed) {
          ctx.fillStyle = "#EAE5DC";
          ctx.font = '600 9px "Inter", -apple-system, sans-serif';
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          ctx.fillText("RECLAIM", width - 12, closeY - 14);
        }

        ctx.strokeStyle = "#2B2D38";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(lastX + 6, closeY + 0.5);
        ctx.lineTo(width - 12, closeY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "#FF4D00";
        ctx.fillRect(lastX + 5, closeY - 2, 4, 4);

        if (!isDimmed) {
          ctx.fillStyle = "#9CA3AF";
          ctx.font = '500 9px "Inter", -apple-system, sans-serif';
          ctx.textAlign = "right";
          ctx.textBaseline = "bottom";
          ctx.fillText(
            `$${lastCandle.close.toFixed(2)}`,
            width - 12,
            closeY - 3,
          );
        }

        ctx.restore();
      }

      ctx.restore();
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            syncCanvasSize();
            if (reducedMotion) drawFrame(0, 1);
          })
        : null;
    ro?.observe(canvas);

    if (reducedMotion) {
      drawFrame(0, 1);
      return () => {
        ro?.disconnect();
      };
    }

    const loop = (ts: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }

      if (startTs === null) {
        startTs = ts;
        lastTickTs = ts;
        lastCandleTs = ts;
      }

      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.01667;
      lastTs = ts;

      const elapsed = ts - startTs;
      const rawProgress = Math.min(1, elapsed / REVEAL_DURATION_MS);
      const easedProgress = 1 - (1 - rawProgress) ** 3;
      const mode = hoverModeRef.current;

      if (rawProgress >= 1) {
        const tickInterval =
          mode !== "idle" || retracing ? ACTIVE_TICK_MS : IDLE_TICK_MS;
        const candleInterval =
          mode !== "idle" || retracing ? ACTIVE_CANDLE_MS : IDLE_CANDLE_MS;

        if (ts - lastTickTs >= tickInterval) {
          lastTickTs = ts;
          tickLiveCandle(mode);
        }
        if (ts - lastCandleTs >= candleInterval) {
          lastCandleTs = ts;
          spawnNextCandle(mode);
        }
      }

      drawFrame(dt, easedProgress);
      rafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (rafId === 0 && !document.hidden) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    startLoop();

    return () => {
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
  }, [reducedMotion, replayKey]);

  return (
    <div
      className="velti-ob-bg"
      data-visible={visible ? "true" : "false"}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="velti-ob-canvas" />
    </div>
  );
}
