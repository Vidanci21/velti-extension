import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { playMechanicalClick, unlockVeltiAudio } from "../utils/soundEngine";
import type { OdometerTempo } from "../utils/veltiSettings";
import { SolanaMarkIcon } from "./Icons";

export type BalanceCurrencyMode = "USD" | "SOL";

export interface OdometerBalanceProps {
  readonly usdValue: number;
  readonly solValue: number;
  readonly currency: BalanceCurrencyMode;
  readonly tempo: OdometerTempo;
  readonly soundEffects: boolean;
  readonly onToggleCurrency: () => void;
}

interface TempoConfig {
  readonly baseDurationMs: number;
  readonly staggerMs: number;
  readonly overshootPx: number;
  readonly recoilPx: number;
}

const TEMPO_CONFIGS: Readonly<Record<OdometerTempo, TempoConfig>> = {
  fast: {
    baseDurationMs: 260,
    staggerMs: 24,
    overshootPx: 4,
    recoilPx: 1.5,
  },
  "bam-bam": {
    baseDurationMs: 740,
    staggerMs: 74,
    overshootPx: 7.5,
    recoilPx: 2.2,
  },
  cinema: {
    baseDurationMs: 1240,
    staggerMs: 112,
    overshootPx: 9.5,
    recoilPx: 2.5,
  },
};

function formatBalanceChars(value: number): readonly string[] {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const formatted = safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return Array.from(formatted);
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Mechanical drum odometer driven by requestAnimationFrame.
 * Leading slot smoothly rolls between vibrant orange "$" and Solana triple-bar mark.
 */
export function OdometerBalance({
  usdValue,
  solValue,
  currency,
  tempo,
  soundEffects,
  onToggleCurrency,
}: OdometerBalanceProps): React.ReactElement {
  const activeValue = currency === "USD" ? usdValue : solValue;
  const targetChars = useMemo(
    () => formatBalanceChars(activeValue),
    [activeValue],
  );

  const [displayChars, setDisplayChars] =
    useState<readonly string[]>(targetChars);
  const [slotOffsets, setSlotOffsets] = useState<readonly number[]>(() =>
    targetChars.map(() => 0),
  );
  const [currencyOffset, setCurrencyOffset] = useState<number>(0);
  const [flashSlots, setFlashSlots] = useState<readonly boolean[]>(() =>
    targetChars.map(() => false),
  );
  const [isNegativeDelta, setIsNegativeDelta] = useState<boolean>(false);

  const prevValueRef = useRef<number>(activeValue);
  const prevCurrencyRef = useRef<BalanceCurrencyMode>(currency);
  const rafRef = useRef<number>(0);
  const soundRef = useRef<boolean>(soundEffects);

  useEffect(() => {
    soundRef.current = soundEffects;
  }, [soundEffects]);

  useEffect(() => {
    const valueChanged = Math.abs(activeValue - prevValueRef.current) > 0.0001;
    const currencyChanged = currency !== prevCurrencyRef.current;

    if (!valueChanged && !currencyChanged) {
      setDisplayChars(targetChars);
      setSlotOffsets(targetChars.map(() => 0));
      setCurrencyOffset(0);
      return;
    }

    const negative = activeValue < prevValueRef.current && !currencyChanged;
    setIsNegativeDelta(negative);
    prevValueRef.current = activeValue;
    prevCurrencyRef.current = currency;

    if (prefersReducedMotion()) {
      setDisplayChars(targetChars);
      setSlotOffsets(targetChars.map(() => 0));
      setCurrencyOffset(0);
      setFlashSlots(targetChars.map(() => false));
      return;
    }

    const cfg = TEMPO_CONFIGS[tempo];
    const startTs = performance.now();
    const totalSlots = targetChars.length;
    const settledFlags = new Array<boolean>(totalSlots).fill(false);
    let lastTickStep = -1;
    let currencySettled = false;

    const animate = (now: number) => {
      const elapsed = now - startTs;
      const nextOffsets: number[] = [];
      const nextChars: string[] = [];
      const nextFlash: boolean[] = [];
      let allDone = true;

      const curProgress = Math.min(1, elapsed / (cfg.baseDurationMs * 0.52));
      if (curProgress < 1) {
        allDone = false;
        const eased = 1 - (1 - curProgress) ** 3;
        const overshoot =
          curProgress > 0.72
            ? Math.sin(((curProgress - 0.72) / 0.28) * Math.PI) *
              cfg.overshootPx
            : 0;
        setCurrencyOffset((1 - eased) * 28 - overshoot);
      } else {
        setCurrencyOffset(0);
        if (!currencySettled && currencyChanged) {
          currencySettled = true;
          playMechanicalClick(soundRef.current, "tick");
        }
      }

      for (let i = 0; i < totalSlots; i += 1) {
        const targetChar = targetChars[i] ?? "0";
        const isDigit = targetChar >= "0" && targetChar <= "9";
        const slotDuration = cfg.baseDurationMs * 0.55 + i * cfg.staggerMs;
        const p = Math.min(1, elapsed / Math.max(120, slotDuration));

        if (!isDigit) {
          nextChars.push(targetChar);
          nextOffsets.push(0);
          nextFlash.push(false);
          continue;
        }

        if (p < 1) {
          allDone = false;
          const targetNum = Number(targetChar);
          if (p < 0.72) {
            const rollProgress = p / 0.72;
            const steps = Math.floor(rollProgress * (6 + i));
            const rollingDigit = (targetNum + 10 - ((6 + i - steps) % 10)) % 10;
            nextChars.push(String(rollingDigit));
            nextOffsets.push(((rollProgress * (6 + i)) % 1) * 14 - 7);
            nextFlash.push(false);

            if (i === totalSlots - 1 && steps !== lastTickStep) {
              lastTickStep = steps;
              playMechanicalClick(soundRef.current, "tick");
            }
          } else {
            const settleP = (p - 0.72) / 0.28;
            const wave =
              Math.sin(settleP * Math.PI) * -cfg.overshootPx +
              Math.sin(settleP * Math.PI * 2) * cfg.recoilPx * (1 - settleP);
            nextChars.push(targetChar);
            nextOffsets.push(wave);
            nextFlash.push(settleP < 0.7);
          }
        } else {
          nextChars.push(targetChar);
          nextOffsets.push(0);
          nextFlash.push(false);
          if (!settledFlags[i]) {
            settledFlags[i] = true;
            if (i === totalSlots - 1 || i === Math.floor(totalSlots / 2)) {
              playMechanicalClick(
                soundRef.current,
                negative ? "negative" : "settle",
              );
            }
          }
        }
      }

      setDisplayChars(nextChars);
      setSlotOffsets(nextOffsets);
      setFlashSlots(nextFlash);

      if (!allDone) {
        rafRef.current = window.requestAnimationFrame(animate);
      } else {
        rafRef.current = 0;
        setDisplayChars(targetChars);
        setSlotOffsets(targetChars.map(() => 0));
        setFlashSlots(targetChars.map(() => false));
      }
    };

    if (rafRef.current !== 0) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(animate);

    return () => {
      if (rafRef.current !== 0) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [activeValue, currency, tempo, targetChars]);

  const handleClick = () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    onToggleCurrency();
  };

  const formattedAria =
    currency === "USD"
      ? `$${formatBalanceChars(usdValue).join("")} USD`
      : `${formatBalanceChars(solValue).join("")} SOL`;

  return (
    <button
      type="button"
      className="v-odo-btn"
      onClick={handleClick}
      aria-label={`Balance ${formattedAria}. Click to toggle USD and SOL`}
      data-testid="velti-odometer"
      data-currency={currency}
      data-tempo={tempo}
    >
      <div className="v-odo-drum">
        {/* Leading currency drum slot: vibrant orange $ <-> Solana triple-bar mark */}
        <div className="v-odo-slot v-odo-slot-currency">
          <div
            className="v-odo-reel"
            style={{
              transform: `translate3d(0, ${currencyOffset.toFixed(2)}px, 0)`,
            }}
          >
            <span className="v-odo-glyph v-odo-glyph-main v-odo-glyph-currency">
              {currency === "USD" ? "$" : <SolanaMarkIcon size={28} />}
            </span>
          </div>
        </div>

        {/* Digit & punctuation drums */}
        {displayChars
          .map((ch, pos) => ({
            slotId: `drum-${displayChars.length - pos}-${ch >= "0" && ch <= "9" ? "d" : ch}`,
            ch,
            isDigit: ch >= "0" && ch <= "9",
            offset: slotOffsets[pos] ?? 0,
            isFlashing: flashSlots[pos] ?? false,
            showCalibrationTick:
              !(ch >= "0" && ch <= "9") || pos === 1 || pos === 4,
          }))
          .map((slot) => (
            <div
              key={slot.slotId}
              className={`v-odo-slot ${!slot.isDigit ? "v-odo-slot-punct" : ""}`}
            >
              {slot.showCalibrationTick ? (
                <>
                  <span
                    className={`v-odo-tick-top ${slot.isFlashing ? (isNegativeDelta ? "v-odo-tick-flash-neg" : "v-odo-tick-flash") : ""}`}
                    aria-hidden="true"
                  />
                  <span
                    className={`v-odo-tick-bot ${slot.isFlashing ? (isNegativeDelta ? "v-odo-tick-flash-neg" : "v-odo-tick-flash") : ""}`}
                    aria-hidden="true"
                  />
                </>
              ) : null}

              <div
                className="v-odo-reel"
                style={{
                  transform: `translate3d(0, ${slot.offset.toFixed(2)}px, 0)`,
                }}
              >
                <span className="v-odo-glyph v-odo-glyph-main">{slot.ch}</span>
              </div>
            </div>
          ))}
      </div>
    </button>
  );
}
