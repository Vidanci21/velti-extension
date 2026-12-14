import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlusIcon } from "../Icons";
import {
  ChartGridBackground,
  type ChartHoverMode,
} from "./ChartGridBackground";
import { type IntroPhase, WordmarkMorph } from "./WordmarkMorph";
import "./onboarding.css";

export interface OnboardingScreenProps {
  readonly onCreateWallet: () => void;
  readonly onImportWallet: () => void;
}

const RULER_TICKS = Array.from({ length: 37 }, (_, i) => i);

function getPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function OnboardingScreen({
  onCreateWallet,
  onImportWallet,
}: OnboardingScreenProps): React.ReactElement {
  const [reducedMotion, setReducedMotion] = useState<boolean>(
    getPrefersReducedMotion,
  );
  const [fontsMeasured, setFontsMeasured] = useState<boolean>(false);
  const [replayKey, setReplayKey] = useState<number>(0);
  const [hoverMode, setHoverMode] = useState<ChartHoverMode>("idle");
  const [notchX, setNotchX] = useState<number>(180);

  const [bgVisible, setBgVisible] = useState<boolean>(reducedMotion);
  const [phase, setPhase] = useState<IntroPhase>(
    reducedMotion ? "velti" : "enter",
  );
  const [wBackingSnapped, setWBackingSnapped] = useState<boolean>(false);
  const [vBackingSnapped, setVBackingSnapped] =
    useState<boolean>(reducedMotion);
  const [subtitleRevealed, setSubtitleRevealed] =
    useState<boolean>(reducedMotion);
  const [primaryRevealed, setPrimaryRevealed] =
    useState<boolean>(reducedMotion);
  const [secondaryRevealed, setSecondaryRevealed] =
    useState<boolean>(reducedMotion);

  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const cancelChoreography = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const runChoreography = useCallback(() => {
    cancelChoreography();

    if (reducedMotion) {
      setBgVisible(true);
      setPhase("velti");
      setWBackingSnapped(false);
      setVBackingSnapped(true);
      setSubtitleRevealed(true);
      setPrimaryRevealed(true);
      setSecondaryRevealed(true);
      return;
    }

    setPhase("enter");
    setWBackingSnapped(false);
    setVBackingSnapped(false);
    setSubtitleRevealed(false);
    setPrimaryRevealed(false);
    setSecondaryRevealed(false);

    const schedule = (delayMs: number, fn: () => void) => {
      const id = window.setTimeout(fn, delayMs);
      timersRef.current.push(id);
    };

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setBgVisible(true);
    });

    schedule(110, () => {
      setPhase("welcome");
    });

    schedule(165, () => {
      setWBackingSnapped(true);
    });

    schedule(1180, () => {
      setWBackingSnapped(false);
      setPhase("morph");
    });

    schedule(1225, () => {
      setVBackingSnapped(true);
    });

    schedule(1380, () => {
      setPhase("velti");
      setSubtitleRevealed(true);
    });

    schedule(1480, () => {
      setPrimaryRevealed(true);
    });

    schedule(1580, () => {
      setSecondaryRevealed(true);
    });
  }, [cancelChoreography, reducedMotion]);

  useEffect(() => {
    if (replayKey < 0 || (!fontsMeasured && !reducedMotion)) return;
    runChoreography();
    return cancelChoreography;
  }, [
    fontsMeasured,
    reducedMotion,
    replayKey,
    runChoreography,
    cancelChoreography,
  ]);

  const handleFontsMeasured = useCallback(() => {
    setFontsMeasured(true);
  }, []);

  const handleReplay = useCallback(() => {
    if (reducedMotion) return;
    cancelChoreography();
    setReplayKey((k) => k + 1);
  }, [cancelChoreography, reducedMotion]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(
      8,
      Math.min(Math.max(8, rect.width - 8), e.clientX - rect.left),
    );
    setNotchX(x);
  };

  return (
    <div
      className="velti-ob-root"
      data-screen="onboarding"
      onPointerMove={handlePointerMove}
    >
      <ChartGridBackground
        visible={bgVisible}
        reducedMotion={reducedMotion}
        replayKey={replayKey}
        hoverMode={hoverMode}
      />

      {/* Silent 1px top ruler ticks with #FF4D00 X-tracking notch */}
      <div className="velti-ob-ruler" aria-hidden="true">
        {RULER_TICKS.map((idx) => (
          <span
            key={idx}
            className={
              idx % 4 === 0
                ? "velti-ob-tick velti-ob-tick-major"
                : "velti-ob-tick"
            }
          />
        ))}
        <span
          className="velti-ob-notch"
          style={{
            transform: `translate3d(${Math.round(notchX - 2)}px, 0, 0)`,
          }}
        />
      </div>

      <div className="velti-ob-layer">
        <WordmarkMorph
          phase={phase}
          wBackingSnapped={wBackingSnapped}
          vBackingSnapped={vBackingSnapped}
          subtitleRevealed={subtitleRevealed}
          reducedMotion={reducedMotion}
          recoilActive={hoverMode === "breakout"}
          onReplay={handleReplay}
          onFontsMeasured={handleFontsMeasured}
        />

        <div className="velti-ob-bottom">
          <div className="velti-ob-actions">
            <button
              type="button"
              className="velti-ob-btn-primary velti-ob-stagger"
              data-revealed={primaryRevealed ? "true" : "false"}
              onMouseEnter={() => setHoverMode("breakout")}
              onMouseLeave={() => setHoverMode("idle")}
              onFocus={() => setHoverMode("breakout")}
              onBlur={() => setHoverMode("idle")}
              onClick={onCreateWallet}
            >
              <PlusIcon size={14} />
              <span>Create New Wallet</span>
            </button>

            <button
              type="button"
              className="velti-ob-btn-secondary velti-ob-stagger"
              data-revealed={secondaryRevealed ? "true" : "false"}
              onMouseEnter={() => setHoverMode("reclaim")}
              onMouseLeave={() => setHoverMode("idle")}
              onFocus={() => setHoverMode("reclaim")}
              onBlur={() => setHoverMode("idle")}
              onClick={onImportWallet}
            >
              <span className="velti-ob-btn-secondary-title">
                Import Existing Wallet
              </span>
              <span className="velti-ob-btn-secondary-sub">
                12-word seed or private key
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
