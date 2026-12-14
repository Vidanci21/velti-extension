import type React from "react";
import { useState } from "react";
import { evaluateVaultPassword } from "../../../wallet/passwordPolicy";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  WarningIcon,
} from "../Icons";
import { ChartGridBackground } from "../onboarding/ChartGridBackground";

export interface CreatePasswordScreenProps {
  readonly stepLabel?: string;
  readonly progressPct?: number;
  readonly password: string;
  readonly confirmPassword: string;
  readonly busy: boolean;
  readonly errorMsg: string | null;
  readonly ctaLabel?: string;
  readonly onBack: () => void;
  readonly onChangePassword: (value: string) => void;
  readonly onChangeConfirmPassword: (value: string) => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}

export function CreatePasswordScreen({
  stepLabel = "Step 1 of 2",
  progressPct = 50,
  password,
  confirmPassword,
  busy,
  errorMsg,
  ctaLabel = "Continue",
  onBack,
  onChangePassword,
  onChangeConfirmPassword,
  onSubmit,
}: CreatePasswordScreenProps): React.ReactElement {
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const check = evaluateVaultPassword(password);
  const passwordsMatch =
    confirmPassword.length > 0 && confirmPassword === password;

  const strengthText =
    password.length === 0
      ? "Required"
      : check.strength === "strong"
        ? "Strong"
        : check.strength === "medium"
          ? "Medium"
          : "Weak";

  const strengthColor =
    password.length === 0
      ? "#636672"
      : check.strength === "weak"
        ? "#EF3B50"
        : "#FF4D00";

  return (
    <div className="v-frame" data-screen="create-password">
      <ChartGridBackground
        visible={true}
        reducedMotion={true}
        replayKey={0}
        dimmed={true}
      />

      <div className="v-shell">
        {/* Top bar: left arrow + step indicator, right side strictly EMPTY (NO V logo) */}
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
            <span className="v-step-label">{stepLabel}</span>
          </div>
        </header>

        <div
          className="v-progress-rail"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="v-progress-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <form onSubmit={onSubmit} className="v-auth-body" noValidate>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <h1 className="v-heading">Create Vault Password</h1>
              <p className="v-sub" style={{ marginTop: 6 }}>
                Encrypts your wallet locally with AES-256.
              </p>
            </div>

            <div>
              <label htmlFor="velti-new-password" className="v-field-label">
                NEW PASSWORD
              </label>
              <div className="v-input-wrap">
                <input
                  id="velti-new-password"
                  name="new-password"
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => onChangePassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="v-input"
                />
                <button
                  type="button"
                  className="v-input-action"
                  aria-label={showPass ? "Hide password" : "Show password"}
                  aria-pressed={showPass}
                  onClick={() => setShowPass((v) => !v)}
                >
                  {showPass ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                </button>
              </div>

              <div className="v-strength-row">
                <div className="v-strength-bars">
                  {[1, 2, 3, 4].map((seg) => {
                    const filled = password.length > 0 && check.score >= seg;
                    return (
                      <div
                        key={seg}
                        className="v-strength-seg"
                        style={{
                          backgroundColor: filled ? strengthColor : "#1E2028",
                        }}
                      />
                    );
                  })}
                </div>
                <span
                  className="v-strength-lbl"
                  style={{ color: strengthColor }}
                >
                  {strengthText}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="velti-confirm-password" className="v-field-label">
                CONFIRM PASSWORD
              </label>
              <div className="v-input-wrap v-input-wrap-active">
                <input
                  id="velti-confirm-password"
                  name="confirm-password"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => onChangeConfirmPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="v-input"
                />
                {passwordsMatch ? (
                  <span
                    role="img"
                    aria-label="Passwords match"
                    style={{
                      color: "#FFFFFF",
                      display: "inline-flex",
                      alignItems: "center",
                      marginRight: 4,
                    }}
                  >
                    <CheckIcon size={14} />
                  </span>
                ) : null}
                <button
                  type="button"
                  className="v-input-action"
                  aria-label={
                    showConfirm
                      ? "Hide confirm password"
                      : "Show confirm password"
                  }
                  aria-pressed={showConfirm}
                  onClick={() => setShowConfirm((v) => !v)}
                >
                  {showConfirm ? (
                    <EyeOffIcon size={15} />
                  ) : (
                    <EyeIcon size={15} />
                  )}
                </button>
              </div>
            </div>

            {errorMsg ? (
              <div className="v-error-box" role="alert" aria-live="polite">
                {errorMsg}
              </div>
            ) : null}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="v-notice">
              <span className="v-notice-icon">
                <WarningIcon size={15} />
              </span>
              <span>Velti cannot recover forgotten passwords.</span>
            </div>

            <button type="submit" disabled={busy} className="v-btn-primary">
              <span>{busy ? "Encrypting..." : ctaLabel}</span>
              {!busy ? <ArrowRightIcon size={14} /> : null}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
