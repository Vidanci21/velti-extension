import type React from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { CutoutMonogram, V_TILE_WIDTH, W_TILE_WIDTH } from "./CutoutMonogram";

export type IntroPhase = "enter" | "welcome" | "morph" | "velti";

export interface WordmarkMorphProps {
  readonly phase: IntroPhase;
  readonly wBackingSnapped: boolean;
  readonly vBackingSnapped: boolean;
  readonly subtitleRevealed: boolean;
  readonly reducedMotion: boolean;
  readonly recoilActive?: boolean;
  readonly onReplay: () => void;
  readonly onFontsMeasured?: () => void;
}

const STAGE_WIDTH = 340;
const CX = STAGE_WIDTH / 2;
const WELCOME_GAP_X = 6;
const VELTI_GAP_X = 8;

interface MeasuredWidths {
  readonly el: number;
  readonly come: number;
  readonly ti: number;
}

const FALLBACK_WIDTHS: MeasuredWidths = {
  el: 40,
  come: 114,
  ti: 30,
};

export function WordmarkMorph({
  phase,
  wBackingSnapped,
  vBackingSnapped,
  subtitleRevealed,
  reducedMotion,
  recoilActive = false,
  onReplay,
  onFontsMeasured,
}: WordmarkMorphProps): React.ReactElement {
  const [ready, setReady] = useState<boolean>(reducedMotion);
  const [widths, setWidths] = useState<MeasuredWidths>(FALLBACK_WIDTHS);

  const elRef = useRef<HTMLSpanElement | null>(null);
  const comeRef = useRef<HTMLSpanElement | null>(null);
  const tiRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      const elW = elRef.current?.getBoundingClientRect().width ?? 0;
      const comeW = comeRef.current?.getBoundingClientRect().width ?? 0;
      const tiW = tiRef.current?.getBoundingClientRect().width ?? 0;
      if (elW > 0 && comeW > 0 && tiW > 0) {
        setWidths({ el: elW, come: comeW, ti: tiW });
      }
      setReady(true);
      onFontsMeasured?.();
    };

    const fonts = document.fonts;
    if (fonts?.ready) {
      void fonts.ready.then(measure, measure);
    } else {
      measure();
    }

    return () => {
      cancelled = true;
    };
  }, [onFontsMeasured]);

  const isEntering = phase === "enter";
  const isWelcome = phase === "welcome";
  const isMorphed = phase === "morph" || phase === "velti";

  // Measured positions: zero horizontal jump when morphing Welcome -> Velti
  const welcomeTotalW = W_TILE_WIDTH + WELCOME_GAP_X + widths.el + widths.come;
  const welcomeWX = CX - welcomeTotalW / 2;
  const welcomeElX = welcomeWX + W_TILE_WIDTH + WELCOME_GAP_X;
  const welcomeComeX = welcomeElX + widths.el;

  const veltiTotalW = V_TILE_WIDTH + VELTI_GAP_X + widths.el + widths.ti;
  const veltiVX = CX - veltiTotalW / 2;
  const veltiElX = veltiVX + V_TILE_WIDTH + VELTI_GAP_X;
  const veltiTiX = veltiElX + widths.el;

  const stampTransition = reducedMotion
    ? "none"
    : "transform 420ms cubic-bezier(0.22, 1.16, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)";
  const exitTransition = reducedMotion
    ? "none"
    : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)";
  const glideTransition = reducedMotion
    ? "none"
    : "transform 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)";

  const wTransform = isEntering
    ? `translate3d(${welcomeWX.toFixed(2)}px, -20px, 0) rotate(-12deg) scale(1.14)`
    : isWelcome
      ? `translate3d(${welcomeWX.toFixed(2)}px, 0px, 0) rotate(0deg) scale(1)`
      : `translate3d(${(welcomeWX - 12).toFixed(2)}px, -24px, 0) rotate(-16deg) scale(0.84)`;

  const vTransform = isMorphed
    ? recoilActive && !reducedMotion
      ? `translate3d(${(veltiVX - 2).toFixed(2)}px, -3px, 0) rotate(-3deg) scale(1.04)`
      : `translate3d(${veltiVX.toFixed(2)}px, 0px, 0) rotate(0deg) scale(1)`
    : `translate3d(${veltiVX.toFixed(2)}px, -20px, 0) rotate(7deg) scale(1.16)`;

  return (
    <div className="velti-ob-hero">
      {/* Hidden measurement spans for exact font-ready width computation */}
      <div className="velti-ob-measure" aria-hidden="true">
        <span ref={elRef} className="velti-ob-word-text">
          el
        </span>
        <span ref={comeRef} className="velti-ob-word-text">
          come
        </span>
        <span ref={tiRef} className="velti-ob-word-text">
          ti
        </span>
      </div>

      <button
        type="button"
        className="velti-ob-wordmark-btn"
        onClick={onReplay}
        aria-label="Velti — click to replay intro animation"
        title="Click to replay intro"
      >
        <div
          className="velti-ob-stage"
          data-ready={ready || reducedMotion ? "true" : "false"}
          data-phase={phase}
        >
          <span className="sr-only">{isMorphed ? "Velti" : "Welcome"}</span>

          {/* Cutout W monogram */}
          <div
            className="velti-ob-tile-slot"
            style={{
              top: "14px",
              zIndex: 8,
              transform: wTransform,
              opacity: isWelcome ? 1 : 0,
              transition: isWelcome ? stampTransition : exitTransition,
              pointerEvents: "none",
            }}
          >
            <CutoutMonogram
              glyph="W"
              backingSnapped={wBackingSnapped}
              reducedMotion={reducedMotion}
            />
          </div>

          {/* Cutout V monogram */}
          <div
            className="velti-ob-tile-slot"
            style={{
              top: "0px",
              zIndex: 9,
              transform: vTransform,
              opacity: isMorphed ? 1 : 0,
              transition: recoilActive
                ? "transform 130ms steps(3, end)"
                : stampTransition,
              pointerEvents: "none",
            }}
          >
            <CutoutMonogram
              glyph="V"
              backingSnapped={vBackingSnapped}
              reducedMotion={reducedMotion}
            />
          </div>

          {/* Shared "el" glides smoothly from Welcome -> Velti */}
          <span
            aria-hidden="true"
            className="velti-ob-word-text velti-ob-word-slot"
            style={{
              transform: isEntering
                ? `translate3d(${welcomeElX.toFixed(2)}px, 16px, 0)`
                : `translate3d(${(isMorphed ? veltiElX : welcomeElX).toFixed(2)}px, 0px, 0)`,
              opacity: isEntering ? 0 : 1,
              transition: isWelcome ? stampTransition : glideTransition,
            }}
          >
            el
          </span>

          {/* "come" suffix exits upward on morph */}
          <span
            aria-hidden="true"
            className="velti-ob-word-text velti-ob-word-slot"
            style={{
              transform: isEntering
                ? `translate3d(${welcomeComeX.toFixed(2)}px, 18px, 0)`
                : isWelcome
                  ? `translate3d(${welcomeComeX.toFixed(2)}px, 0px, 0)`
                  : `translate3d(${welcomeComeX.toFixed(2)}px, -18px, 0)`,
              opacity: isWelcome ? 1 : 0,
              transition: isWelcome ? stampTransition : exitTransition,
            }}
          >
            come
          </span>

          {/* "ti" suffix snaps in tightly next to "el" */}
          <span
            aria-hidden="true"
            className="velti-ob-word-text velti-ob-word-slot"
            style={{
              transform: isMorphed
                ? `translate3d(${veltiTiX.toFixed(2)}px, 0px, 0)`
                : `translate3d(${veltiTiX.toFixed(2)}px, 18px, 0)`,
              opacity: isMorphed ? 1 : 0,
              transition: stampTransition,
              transitionDelay: isMorphed && !reducedMotion ? "70ms" : "0ms",
            }}
          >
            ti
          </span>

          {/* Sharp slightly angled (-1.5deg) #FF4D00 underline */}
          <span
            aria-hidden="true"
            className="velti-ob-underline"
            style={{
              left: `${(veltiVX + 2).toFixed(1)}px`,
              width: `${Math.max(96, veltiTotalW - 2).toFixed(1)}px`,
              transform: isMorphed
                ? "rotate(-1.5deg) scaleX(1)"
                : "rotate(-1.5deg) scaleX(0)",
              opacity: isMorphed ? 1 : 0,
              transition: reducedMotion
                ? "none"
                : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1) 120ms, opacity 200ms ease 120ms",
            }}
          />
        </div>
      </button>

      {/* Centered 2-line subtitle (max-width 240px, NO trailing period) */}
      <div className="velti-ob-subtitle-mask">
        <p
          className="velti-ob-subtitle"
          data-revealed={subtitleRevealed ? "true" : "false"}
        >
          Open-source non-custodial Solana terminal trading extension
        </p>
      </div>
    </div>
  );
}
