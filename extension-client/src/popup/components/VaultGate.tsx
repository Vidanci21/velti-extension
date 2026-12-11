import type React from "react";
import { useState } from "react";
import type { WalletStatusData } from "../../shared/hudProtocol";
import { evaluateVaultPassword } from "../../wallet/passwordPolicy";

export interface VaultGateProps {
  readonly status: WalletStatusData;
  readonly password: string;
  readonly confirmPassword: string;
  readonly referralInput: string;
  readonly unlockPassword: string;
  readonly busy: boolean;
  readonly onChangePassword: (v: string) => void;
  readonly onChangeConfirmPassword: (v: string) => void;
  readonly onChangeReferralInput: (v: string) => void;
  readonly onChangeUnlockPassword: (v: string) => void;
  readonly onCreateVault: (event: React.FormEvent) => void;
  readonly onUnlockVault: (event: React.FormEvent) => void;
  readonly onResetVault: () => void;
}

function shorten(addr: string, head = 10, tail = 10): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function VaultGate({
  status,
  password,
  confirmPassword,
  referralInput,
  unlockPassword,
  busy,
  onChangePassword,
  onChangeConfirmPassword,
  onChangeReferralInput,
  onChangeUnlockPassword,
  onCreateVault,
  onUnlockVault,
  onResetVault,
}: VaultGateProps): React.ReactElement {
  const [confirmReset, setConfirmReset] = useState(false);
  const check = evaluateVaultPassword(password);

  if (!status.exists) {
    return (
      <form onSubmit={onCreateVault} className="ag-card space-y-3 p-4">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-[14px] font-black"
            style={{ backgroundColor: "var(--ac)", color: "var(--ac-on)" }}
          >
            AG
          </div>
          <div>
            <h2 className="text-[14px] font-extrabold tracking-tight">
              Create Isolated SOL Vault
            </h2>
            <p className="text-[10px]" style={{ color: "var(--tx2)" }}>
              Local BIP-39 Solana wallet · Keys never leave browser
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="ag-vault-password"
            className="mb-1 block text-[11px] font-semibold"
            style={{ color: "var(--tx2)" }}
          >
            Vault Password (min 8 chars)
          </label>
          <input
            id="ag-vault-password"
            type="password"
            value={password}
            onChange={(e) => onChangePassword(e.target.value)}
            placeholder="••••••••"
            className="ag-input w-full px-3 py-2 text-[12px]"
          />
          <div className="ag-subpanel mt-2 space-y-1 p-2">
            <div className="flex items-center justify-between text-[10px]">
              <span style={{ color: "var(--tx2)" }}>Strength</span>
              <span
                className="ag-mono font-extrabold uppercase"
                style={{
                  color:
                    password.length === 0
                      ? "var(--tx3)"
                      : check.strength === "strong"
                        ? "var(--low)"
                        : check.strength === "medium"
                          ? "var(--med)"
                          : "var(--high)",
                }}
              >
                {password.length === 0 ? "Required" : check.strength}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[1, 2, 3, 4].map((step) => {
                const active = password.length > 0 && check.score >= step;
                const color =
                  check.strength === "strong"
                    ? "var(--low)"
                    : check.strength === "medium"
                      ? "var(--med)"
                      : "var(--high)";
                return (
                  <div
                    key={step}
                    className="h-1 rounded-full"
                    style={{ backgroundColor: active ? color : "var(--s1)" }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="ag-confirm-password"
            className="mb-1 block text-[11px] font-semibold"
            style={{ color: "var(--tx2)" }}
          >
            Confirm Password
          </label>
          <input
            id="ag-confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(e) => onChangeConfirmPassword(e.target.value)}
            placeholder="••••••••"
            className="ag-input w-full px-3 py-2 text-[12px]"
          />
        </div>

        <div>
          <label
            htmlFor="ag-referral-code"
            className="mb-1 block text-[11px] font-semibold"
            style={{ color: "var(--tx2)" }}
          >
            Referral Code (optional)
          </label>
          <input
            id="ag-referral-code"
            type="text"
            value={referralInput}
            onChange={(e) => onChangeReferralInput(e.target.value)}
            placeholder="e.g. AB12CD34"
            className="ag-input w-full px-3 py-1.5 text-[12px] uppercase"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="ag-btn-primary w-full rounded-full py-2.5 text-[12px] font-extrabold disabled:opacity-50"
        >
          {busy ? "Encrypting Locally..." : "Generate & Encrypt Vault"}
        </button>

        <p
          className="ag-subpanel p-2.5 text-[10px]"
          style={{ color: "var(--tx2)" }}
        >
          Encrypted locally with Web Crypto{" "}
          <code className="ag-mono font-semibold">PBKDF2 + AES-GCM-256</code>.
          External private-key import is disabled for custody isolation.
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={onUnlockVault} className="ag-card space-y-3 p-4">
      <div className="flex flex-col items-center pt-2 text-center">
        <div
          className={`ag-lock-badge flex items-center justify-center text-[24px] font-black tracking-tighter ${
            unlockPassword.length > 0 ? "ag-lock-badge-lifted" : ""
          }`}
        >
          AG
        </div>
        <div
          className="mt-3 text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--tx3)" }}
        >
          Stored Public Address
        </div>
        <div className="ag-mono mt-0.5 text-[12px] font-bold">
          {status.publicKey ? shorten(status.publicKey) : "—"}
        </div>
      </div>

      <div>
        <label
          htmlFor="ag-unlock-password"
          className="mb-1 block text-[11px] font-semibold"
          style={{ color: "var(--tx2)" }}
        >
          Enter Vault Password to Unlock Signing
        </label>
        <input
          id="ag-unlock-password"
          type="password"
          value={unlockPassword}
          onChange={(e) => onChangeUnlockPassword(e.target.value)}
          placeholder="••••••••"
          className="ag-input w-full px-3 py-2 text-[12px]"
        />
      </div>

      <button
        type="submit"
        disabled={busy || unlockPassword.length === 0}
        className="ag-btn-primary w-full rounded-full py-2.5 text-[12px] font-extrabold disabled:opacity-50"
      >
        {busy ? "Decrypting..." : "Unlock Vault"}
      </button>

      {confirmReset ? (
        <div
          className="space-y-2 rounded-2xl border p-2.5 text-[10px]"
          style={{
            backgroundColor: "var(--exit-bg)",
            borderColor: "var(--exit-bevel)",
            color: "var(--high)",
          }}
        >
          <p>
            Delete this encrypted vault? Ensure you saved your private key
            backup or 12-word recovery phrase before resetting.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmReset(false)}
              className="ag-btn px-2.5 py-1 text-[10px] font-semibold"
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
              className="ag-btn-danger px-2.5 py-1 text-[10px] font-bold"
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
          className="w-full py-1 text-[10px] font-semibold hover:underline"
          style={{ color: "var(--tx3)" }}
        >
          Reset Vault
        </button>
      )}
    </form>
  );
}
