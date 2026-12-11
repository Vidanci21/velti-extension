import type React from "react";
import { useState } from "react";
import type { HealthResponse } from "../../../../shared-contracts/api-types";
import type { WalletStatusData } from "../../shared/hudProtocol";
import type { WalletPreferences } from "../../shared/popupProtocol";

export type ExportKind = "solana" | "mnemonic" | null;

const SLIPPAGE_PRESETS = [
  { bps: 50, label: "0.5%" },
  { bps: 100, label: "1%" },
  { bps: 200, label: "2%" },
  { bps: 500, label: "5%" },
] as const;

const PRIORITY_PRESETS = [
  { lamports: 0, label: "Base" },
  { lamports: 100_000, label: "Fast" },
  { lamports: 500_000, label: "Turbo" },
] as const;

const JITO_PRESETS = [
  { lamports: 0, label: "Off" },
  { lamports: 100_000, label: "0.0001" },
  { lamports: 500_000, label: "0.0005" },
  { lamports: 1_000_000, label: "0.001" },
] as const;

const AUTO_LOCK_PRESETS = [
  { minutes: 5, label: "5m" },
  { minutes: 15, label: "15m" },
  { minutes: 30, label: "30m" },
  { minutes: 60, label: "1h" },
  { minutes: 0, label: "Off" },
] as const;

export interface VaultSettingsProps {
  readonly status: WalletStatusData;
  readonly preferences: WalletPreferences | null;
  readonly health: HealthResponse | null;
  readonly localVersion: string;
  readonly busy: boolean;
  readonly exportKind: ExportKind;
  readonly exportPassword: string;
  readonly revealedSecret: string | null;
  readonly copiedSecret: boolean;
  readonly onSavePrefs: (patch: Partial<WalletPreferences>) => void;
  readonly onChangeExportKind: (kind: ExportKind) => void;
  readonly onChangeExportPassword: (val: string) => void;
  readonly onExportSecret: (event: React.FormEvent) => void;
  readonly onCopySecret: (val: string) => void;
  readonly onHideSecret: () => void;
  readonly onResetVault: () => void;
}

export function VaultSettings({
  status,
  preferences,
  health,
  localVersion,
  busy,
  exportKind,
  exportPassword,
  revealedSecret,
  copiedSecret,
  onSavePrefs,
  onChangeExportKind,
  onChangeExportPassword,
  onExportSecret,
  onCopySecret,
  onHideSecret,
  onResetVault,
}: VaultSettingsProps): React.ReactElement {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const slippage = preferences?.slippageBps ?? 100;
  const priority = preferences?.priorityFeeLamports ?? 0;
  const jitoTip = preferences?.jitoTipLamports ?? 0;
  const autoLock = status.autoLockMinutes ?? preferences?.autoLockMinutes ?? 15;

  return (
    <div className="space-y-2.5">
      {/* Execution Presets */}
      <div className="ag-card space-y-2.5 p-3">
        <div className="text-[11px] font-extrabold">
          Execution &amp; Session Settings
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span style={{ color: "var(--tx2)" }}>Slippage</span>
            <span className="ag-mono font-bold">
              {(slippage / 100).toFixed(1)}% ({slippage} bps)
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {SLIPPAGE_PRESETS.map((opt) => (
              <button
                key={opt.bps}
                type="button"
                disabled={busy || !preferences}
                onClick={() => onSavePrefs({ slippageBps: opt.bps })}
                className={`ag-mono py-1 text-[10px] font-bold ${
                  slippage === opt.bps ? "ag-pill ag-pill-active" : "ag-btn"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span style={{ color: "var(--tx2)" }}>Priority Fee</span>
            <span className="ag-mono font-bold">
              {(priority / 1e9).toFixed(5)} SOL
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {PRIORITY_PRESETS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                disabled={busy || !preferences}
                onClick={() =>
                  onSavePrefs({ priorityFeeLamports: opt.lamports })
                }
                className={`py-1 text-[10px] font-bold ${
                  priority === opt.lamports
                    ? "ag-pill ag-pill-active"
                    : "ag-btn"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span style={{ color: "var(--tx2)" }}>Jito Tip (SOL)</span>
            <span className="ag-mono font-bold">
              {(jitoTip / 1e9).toFixed(4)} SOL
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {JITO_PRESETS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                disabled={busy || !preferences}
                onClick={() => onSavePrefs({ jitoTipLamports: opt.lamports })}
                className={`ag-mono py-1 text-[10px] font-bold ${
                  jitoTip === opt.lamports ? "ag-pill ag-pill-active" : "ag-btn"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span style={{ color: "var(--tx2)" }}>Session &amp; Auto-Lock</span>
            <span className="ag-mono font-bold">
              {status.autoLockState === "paused_active_guards"
                ? "Paused (Active Guard)"
                : autoLock === 0
                  ? "Disabled"
                  : `${autoLock}m`}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {AUTO_LOCK_PRESETS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                disabled={busy || !preferences}
                onClick={() => onSavePrefs({ autoLockMinutes: opt.minutes })}
                className={`ag-mono py-1 text-[10px] font-bold ${
                  autoLock === opt.minutes ? "ag-pill ag-pill-active" : "ag-btn"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Password-gated Backup & Export */}
      <div className="ag-card space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[11px] font-extrabold">Local Key Backup</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onChangeExportKind(exportKind === "solana" ? null : "solana");
                onHideSecret();
              }}
              className="text-[10px] font-bold"
              style={{ color: "var(--ac-tx)" }}
            >
              {exportKind === "solana" ? "Close" : "Export Private Key"}
            </button>
            {status.hasMnemonic && (
              <button
                type="button"
                onClick={() => {
                  onChangeExportKind(
                    exportKind === "mnemonic" ? null : "mnemonic",
                  );
                  onHideSecret();
                }}
                className="text-[10px] font-bold"
                style={{ color: "var(--tx2)" }}
              >
                Export 12-Word Seed
              </button>
            )}
          </div>
        </div>

        {exportKind !== null && !revealedSecret && (
          <form onSubmit={onExportSecret} className="flex gap-1.5">
            <input
              type="password"
              value={exportPassword}
              onChange={(e) => onChangeExportPassword(e.target.value)}
              placeholder="Confirm password"
              className="ag-input min-w-0 flex-1 px-2.5 py-1 text-[11px]"
            />
            <button
              type="submit"
              disabled={busy || exportPassword.length === 0}
              className="ag-btn-primary px-3 py-1 text-[11px] font-extrabold disabled:opacity-50"
            >
              Reveal
            </button>
          </form>
        )}

        {revealedSecret && (
          <div className="space-y-1.5">
            <div
              className="ag-subpanel ag-mono break-all p-2 text-[10px] font-semibold"
              style={{ color: "var(--med)" }}
            >
              {revealedSecret}
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => onCopySecret(revealedSecret)}
                className="ag-btn px-2 py-0.5 text-[10px] font-bold"
              >
                {copiedSecret ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={onHideSecret}
                className="ag-btn px-2 py-0.5 text-[10px] font-bold"
              >
                Hide
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Delete / Reset Vault + Version */}
      <div className="ag-card flex items-center justify-between gap-2 p-3">
        <div className="ag-mono text-[10px]" style={{ color: "var(--tx3)" }}>
          v{localVersion} · {health ? health.mode.toUpperCase() : "OFFLINE"}
        </div>
        {confirmDelete ? (
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="ag-btn px-2 py-1 text-[10px] font-bold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmDelete(false);
                onResetVault();
              }}
              className="ag-btn-danger px-2 py-1 text-[10px] font-bold"
            >
              Confirm Delete
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
            className="ag-btn-danger px-2.5 py-1 text-[10px] font-bold"
          >
            Delete Vault
          </button>
        )}
      </div>
    </div>
  );
}
