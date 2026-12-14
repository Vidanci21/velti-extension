import type React from "react";
import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, ClipboardIcon } from "../Icons";
import { ChartGridBackground } from "../onboarding/ChartGridBackground";

export interface ImportWalletScreenProps {
  readonly busy: boolean;
  readonly errorMsg: string | null;
  readonly onBack: () => void;
  readonly onContinue: (secretInput: string) => void;
}

type ImportMode = "phrase" | "privateKey";

const EMPTY_WORDS: readonly string[] = Array.from({ length: 12 }, () => "");

export function ImportWalletScreen({
  busy,
  errorMsg,
  onBack,
  onContinue,
}: ImportWalletScreenProps): React.ReactElement {
  const [mode, setMode] = useState<ImportMode>("phrase");
  const [words, setWords] = useState<string[]>([...EMPTY_WORDS]);
  const [focusedIdx, setFocusedIdx] = useState<number>(0);
  const [privateKey, setPrivateKey] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (mode === "phrase") {
      setFocusedIdx(0);
      inputRefs.current[0]?.focus();
    }
  }, [mode]);

  const applyPastedText = (raw: string, startIndex = 0) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (mode === "privateKey") {
      setPrivateKey(trimmed);
      setLocalError(null);
      return;
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      const next = [...words];
      for (let i = 0; i < 12 && i < tokens.length; i += 1) {
        const idx = tokens.length >= 12 ? i : startIndex + i;
        if (idx < 12) next[idx] = tokens[i] ?? "";
      }
      setWords(next);
      setLocalError(null);
      const focusIdx = Math.min(
        11,
        (tokens.length >= 12 ? tokens.length : startIndex + tokens.length) - 1,
      );
      setFocusedIdx(focusIdx);
      inputRefs.current[focusIdx]?.focus();
    } else {
      const next = [...words];
      next[startIndex] = tokens[0] ?? "";
      setWords(next);
      setLocalError(null);
    }
  };

  const handleCellChange = (idx: number, value: string) => {
    setLocalError(null);
    if (/\s/.test(value)) {
      const parts = value.trim().split(/\s+/).filter(Boolean);
      if (parts.length > 1) {
        applyPastedText(value, idx);
        return;
      }
      const next = [...words];
      next[idx] = parts[0] ?? "";
      setWords(next);
      if (value.endsWith(" ") && idx < 11) {
        setFocusedIdx(idx + 1);
        inputRefs.current[idx + 1]?.focus();
      }
      return;
    }
    const next = [...words];
    next[idx] = value;
    setWords(next);
  };

  const handlePasteButton = async () => {
    setLocalError(null);
    try {
      const text = await navigator.clipboard?.readText();
      if (text) {
        applyPastedText(text, 0);
      } else {
        setLocalError("Clipboard is empty.");
      }
    } catch {
      setLocalError("Clipboard access denied. Paste directly with Ctrl+V.");
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    if (mode === "phrase") {
      const cleaned = words.map((w) => w.trim().toLowerCase()).filter(Boolean);
      if (cleaned.length !== 12) {
        setLocalError("Enter all 12 recovery words to continue.");
        const firstEmpty = words.findIndex((w) => w.trim().length === 0);
        if (firstEmpty >= 0) {
          setFocusedIdx(firstEmpty);
          inputRefs.current[firstEmpty]?.focus();
        }
        return;
      }
      onContinue(cleaned.join(" "));
      return;
    }
    const key = privateKey.trim();
    if (key.length < 32) {
      setLocalError("Enter a valid Solana private key (Base58 or JSON array).");
      return;
    }
    onContinue(key);
  };

  const activeError = localError ?? errorMsg;

  return (
    <div className="v-frame" data-screen="import-wallet">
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
              aria-label="Back"
            >
              <ArrowLeftIcon size={16} />
            </button>
            <span className="v-step-label">Step 1 of 2</span>
          </div>
        </header>

        <div
          className="v-progress-rail"
          role="progressbar"
          aria-valuenow={50}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="v-progress-fill" style={{ width: "50%" }} />
        </div>

        <form onSubmit={handleSubmit} className="v-auth-body" noValidate>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <h1 className="v-heading">Import Wallet</h1>
              <p className="v-sub" style={{ marginTop: 6 }}>
                Enter your 12-word phrase or private key.
              </p>
            </div>

            <div
              className="v-import-tabs"
              role="tablist"
              aria-label="Import mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "phrase"}
                className={
                  mode === "phrase"
                    ? "v-import-tab v-import-tab-active"
                    : "v-import-tab"
                }
                onClick={() => {
                  setMode("phrase");
                  setLocalError(null);
                }}
              >
                Recovery Phrase
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "privateKey"}
                className={
                  mode === "privateKey"
                    ? "v-import-tab v-import-tab-active"
                    : "v-import-tab"
                }
                onClick={() => {
                  setMode("privateKey");
                  setLocalError(null);
                }}
              >
                Private Key
              </button>
            </div>

            {mode === "phrase" ? (
              <div className="v-seed-wrap">
                <div className="v-seed-grid">
                  {words.map((word, idx) => {
                    const num = String(idx + 1).padStart(2, "0");
                    return (
                      <label
                        key={num}
                        className={
                          focusedIdx === idx
                            ? "v-seed-cell v-seed-cell-focused"
                            : "v-seed-cell"
                        }
                        style={{ cursor: "text" }}
                      >
                        <span className="v-seed-idx">{num}</span>
                        <input
                          ref={(el) => {
                            inputRefs.current[idx] = el;
                          }}
                          type="text"
                          value={word}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          aria-label={`Word ${num}`}
                          onFocus={() => setFocusedIdx(idx)}
                          onChange={(e) =>
                            handleCellChange(idx, e.target.value)
                          }
                          onPaste={(e) => {
                            const pasted = e.clipboardData.getData("text");
                            if (pasted.trim().includes(" ")) {
                              e.preventDefault();
                              applyPastedText(pasted, idx);
                            }
                          }}
                          className="v-seed-input"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="velti-import-pk" className="v-field-label">
                  SOLANA PRIVATE KEY (BASE58)
                </label>
                <textarea
                  id="velti-import-pk"
                  rows={5}
                  value={privateKey}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(e) => {
                    setPrivateKey(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="Paste Base58 secret key or [u8; 64] JSON array..."
                  style={{
                    width: "100%",
                    resize: "none",
                    borderRadius: 8,
                    border: "1px solid var(--velti-border-default)",
                    backgroundColor: "var(--velti-bg-card)",
                    padding: 12,
                    fontSize: 12.5,
                    lineHeight: 1.45,
                    color: "#FFFFFF",
                    fontFamily: "var(--velti-font-sans)",
                    fontVariantNumeric: "tabular-nums",
                    outline: "none",
                  }}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void handlePasteButton()}
              className="v-btn-secondary"
              style={{ color: "#EAE5DC" }}
            >
              <ClipboardIcon size={14} />
              <span>Paste from Clipboard</span>
            </button>

            {activeError ? (
              <div className="v-error-box" role="alert" aria-live="polite">
                {activeError}
              </div>
            ) : null}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <p
              className="v-sub"
              style={{ textAlign: "center", fontSize: 11.5 }}
            >
              Your phrase stays encrypted locally on this device.
            </p>

            <button type="submit" disabled={busy} className="v-btn-primary">
              <span>Continue</span>
              <ArrowRightIcon size={14} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
