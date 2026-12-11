import type React from "react";

export interface VaultHeaderProps {
  readonly unlocked: boolean;
  readonly publicKey: string | null;
  readonly guardStatus: "ARMED" | "OFF" | "DUMP";
  readonly activeGuardCount: number;
  readonly theme: "light" | "dark";
  readonly copiedAddress: boolean;
  readonly busy: boolean;
  readonly onCopyAddress: () => void;
  readonly onToggleTheme: () => void;
  readonly onLock: () => void;
}

function shorten(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function VaultHeader({
  unlocked,
  publicKey,
  guardStatus,
  activeGuardCount,
  theme,
  copiedAddress,
  busy,
  onCopyAddress,
  onToggleTheme,
  onLock,
}: VaultHeaderProps): React.ReactElement {
  return (
    <header className="ag-header flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tracking-tight"
          style={{ backgroundColor: "var(--ac)", color: "var(--ac-on)" }}
        >
          AG
        </span>
        {unlocked && publicKey ? (
          <button
            type="button"
            onClick={onCopyAddress}
            aria-label="Copy Solana address"
            className="ag-btn flex min-w-0 items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold"
          >
            <span className="ag-mono truncate">{shorten(publicKey)}</span>
            <span style={{ color: "var(--ac-tx)" }}>
              {copiedAddress ? "Copied" : "Copy"}
            </span>
          </button>
        ) : (
          <div className="min-w-0">
            <h1 className="text-[13px] font-extrabold tracking-tight">Velti</h1>
            <p className="text-[9px]" style={{ color: "var(--tx2)" }}>
              Solana Tactical Vault
            </p>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {unlocked && (
          <output
            aria-label={`Guard status: ${guardStatus}`}
            className="ag-mono inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-extrabold"
            style={{
              backgroundColor:
                guardStatus === "DUMP"
                  ? "var(--high)"
                  : guardStatus === "ARMED"
                    ? "var(--low-soft)"
                    : "var(--s3)",
              borderColor:
                guardStatus === "DUMP"
                  ? "var(--high)"
                  : guardStatus === "ARMED"
                    ? "var(--low-border)"
                    : "var(--line)",
              color:
                guardStatus === "DUMP"
                  ? "#ffffff"
                  : guardStatus === "ARMED"
                    ? "var(--low)"
                    : "var(--tx2)",
            }}
          >
            {guardStatus}
            {activeGuardCount > 0 ? ` (${activeGuardCount})` : ""}
          </output>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="ag-btn px-2 py-1 text-[10px] font-bold"
        >
          {theme === "light" ? "Dark" : "Light"}
        </button>

        {unlocked && (
          <button
            type="button"
            disabled={busy}
            onClick={onLock}
            className="ag-btn px-2 py-1 text-[10px] font-bold disabled:opacity-50"
          >
            Lock
          </button>
        )}
      </div>
    </header>
  );
}
