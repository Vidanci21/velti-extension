import type React from "react";
import { useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  EyeIcon,
} from "../Icons";
import { ChartGridBackground } from "../onboarding/ChartGridBackground";

export interface RecoveryPhraseScreenProps {
  readonly mnemonic: string;
  readonly copied: boolean;
  readonly onBack?: () => void;
  readonly onCopy: () => void;
  readonly onConfirmSaved: () => void;
}

export function RecoveryPhraseScreen({
  mnemonic,
  copied,
  onBack,
  onCopy,
  onConfirmSaved,
}: RecoveryPhraseScreenProps): React.ReactElement {
  const [revealed, setRevealed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  const words = mnemonic
    .trim()
    .split(/\s+/)
    .slice(0, 12)
    .map((word, idx) => ({
      id: `${idx + 1}:${word}`,
      index: String(idx + 1).padStart(2, "0"),
      word,
    }));

  return (
    <div className="v-frame" data-screen="recovery-phrase">
      <ChartGridBackground
        visible={true}
        reducedMotion={true}
        replayKey={0}
        dimmed={true}
      />

      <div className="v-shell">
        <header className="v-topbar v-topbar-clean">
          <div className="v-topbar-left">
            <button
              type="button"
              className="v-back-btn"
              onClick={onBack}
              disabled={!onBack}
              aria-label="Back"
              style={!onBack ? { opacity: 0.45, cursor: "default" } : undefined}
            >
              <ArrowLeftIcon size={16} />
            </button>
            <span className="v-step-label">Step 2 of 2</span>
          </div>
        </header>

        <div
          className="v-progress-rail"
          role="progressbar"
          aria-valuenow={100}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="v-progress-fill" style={{ width: "100%" }} />
        </div>

        <div className="v-auth-body">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <h1 className="v-heading">12-Word Recovery Phrase</h1>
              <p className="v-sub" style={{ marginTop: 6 }}>
                Write these down offline. Never share them.
              </p>
            </div>

            {/* 3x4 numbered grid with ONE centered Reveal Phrase pill */}
            <div className="v-seed-wrap">
              <div className="v-seed-grid">
                {words.map((entry) => (
                  <div key={entry.id} className="v-seed-cell">
                    <span className="v-seed-idx">{entry.index}</span>
                    <span
                      className={`v-seed-word ${
                        revealed ? "" : "v-seed-word-hidden"
                      }`}
                    >
                      {entry.word}
                    </span>
                  </div>
                ))}
              </div>

              {!revealed ? (
                <div className="v-seed-reveal-overlay">
                  <button
                    type="button"
                    className="v-seed-reveal-pill"
                    onClick={() => setRevealed(true)}
                  >
                    <EyeIcon size={14} />
                    <span>Reveal Phrase</span>
                  </button>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={onCopy}
              className="v-btn-secondary"
              style={{ color: "#EAE5DC" }}
            >
              {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              <span>{copied ? "Phrase Copied" : "Copy Phrase"}</span>
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label className="v-check-row">
              <input
                type="checkbox"
                className="v-check-native"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              <span
                className={
                  acknowledged ? "v-check-box v-check-box-on" : "v-check-box"
                }
                aria-hidden="true"
              >
                {acknowledged ? <CheckIcon size={11} /> : null}
              </span>
              <span>I saved my recovery phrase offline</span>
            </label>

            <button
              type="button"
              disabled={!acknowledged}
              onClick={onConfirmSaved}
              className="v-btn-primary"
            >
              <span>Open Velti Vault</span>
              <ArrowRightIcon size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
