import type React from "react";
import { useState } from "react";
import { EyeIcon, EyeOffIcon, LockIcon } from "../Icons";
import { ChartGridBackground } from "../onboarding/ChartGridBackground";

export interface UnlockVaultScreenProps {
  readonly unlockPassword: string;
  readonly busy: boolean;
  readonly errorMsg: string | null;
  readonly onChangeUnlockPassword: (value: string) => void;
  readonly onUnlockVault: (event: React.FormEvent) => void;
  readonly onResetVault: () => void;
}

export function UnlockVaultScreen({
  unlockPassword,
  busy,
  errorMsg,
  onChangeUnlockPassword,
  onUnlockVault,
  onResetVault,
}: UnlockVaultScreenProps): React.ReactElement {
  const [showPassword, setShowPassword] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="v-frame" data-screen="unlock-vault">
      <ChartGridBackground
        visible={true}
        reducedMotion={true}
        replayKey={0}
        dimmed={true}
      />

      <div className="v-shell">
        {/* Strictly NO top nav bar, NO back arrow, NO step counter, NO V logo */}
        <form onSubmit={onUnlockVault} className="v-auth-center" noValidate>
          <div style={{ textAlign: "center", marginBottom: 12 }}>
            <div className="v-kicker">GLAD TO SEE YOU AGAIN</div>
            <h1 className="v-heading" style={{ marginTop: 10, fontSize: 25 }}>
              Unlock Vault
            </h1>
            <p className="v-sub" style={{ marginTop: 8 }}>
              Enter your password to access your wallet.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label htmlFor="velti-unlock-password" className="v-field-label">
                PASSWORD
              </label>
              <div className="v-input-wrap v-input-wrap-active">
                <input
                  id="velti-unlock-password"
                  name="current-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={unlockPassword}
                  onChange={(e) => onChangeUnlockPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="v-input"
                />
                <button
                  type="button"
                  className="v-input-action"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? (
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

            <button
              type="submit"
              disabled={busy || unlockPassword.length === 0}
              className="v-btn-primary"
            >
              <LockIcon size={14} />
              <span>{busy ? "Decrypting..." : "Unlock Vault"}</span>
            </button>

            <p
              className="v-sub"
              style={{
                textAlign: "center",
                fontSize: 11.5,
                color: "var(--velti-text-muted)",
              }}
            >
              Keys stay strictly in browser session RAM
            </p>
          </div>
        </form>

        <footer className="v-unlock-footer">
          {confirmReset ? (
            <div
              style={{
                width: "100%",
                padding: 12,
                borderRadius: 8,
                border: "1px solid var(--velti-border-danger)",
                backgroundColor: "var(--velti-bg-danger)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.4,
                  color: "var(--velti-border-danger)",
                }}
              >
                Delete local encrypted vault? Make sure your 12-word recovery
                phrase is backed up offline.
              </p>
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmReset(false)}
                  className="v-seg-btn"
                  style={{
                    border: "1px solid var(--velti-border-default)",
                    backgroundColor: "var(--velti-bg-card)",
                    color: "#FFFFFF",
                    height: 30,
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmReset(false);
                    onResetVault();
                  }}
                  className="v-seg-btn"
                  style={{
                    backgroundColor: "var(--velti-border-danger)",
                    color: "#FFFFFF",
                    fontWeight: 600,
                    height: 30,
                  }}
                >
                  Confirm Reset
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmReset(true)}
              className="v-text-link"
            >
              Forgot password? Reset wallet
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
