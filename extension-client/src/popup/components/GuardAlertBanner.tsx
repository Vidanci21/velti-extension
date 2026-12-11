import type React from "react";
import type { GuardAutoExitEvent } from "../../../../shared-contracts/api-types";

export interface GuardAlertBannerProps {
  readonly alert: GuardAutoExitEvent;
  readonly tokenSymbol?: string;
  readonly busy: boolean;
  readonly onEmergencyExit: () => void;
  readonly onOpenGuard: () => void;
  readonly onDismiss: () => void;
}

export function GuardAlertBanner({
  alert,
  tokenSymbol,
  busy,
  onEmergencyExit,
  onOpenGuard,
  onDismiss,
}: GuardAlertBannerProps): React.ReactElement {
  const label =
    tokenSymbol ?? `${alert.mint.slice(0, 4)}...${alert.mint.slice(-4)}`;
  return (
    <div
      className="ag-alert-banner flex items-center justify-between gap-2"
      role="alert"
      aria-live="assertive"
    >
      <button
        type="button"
        onClick={onOpenGuard}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/15 text-[12px] font-black">
          !
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold leading-tight tracking-tight">
            <span>DEV DUMP</span>
            <span className="ag-mono rounded bg-black/25 px-1 py-0.5 text-[10px]">
              −{Math.abs(alert.dumpPct).toFixed(1)}%
            </span>
          </div>
          <div className="truncate text-[10px] text-white/90">
            {label} · {alert.reason.replaceAll("_", " ")}
          </div>
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={onEmergencyExit}
          className="rounded-lg bg-white px-2.5 py-1.5 text-[10px] font-extrabold text-[#991b1b] shadow-sm transition hover:bg-white/90 active:scale-95 disabled:opacity-60"
        >
          {busy ? "Exiting..." : "Exit 100%"}
        </button>
        <button
          type="button"
          aria-label="Dismiss dump alert"
          onClick={onDismiss}
          className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold text-white/80 hover:bg-white/15 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
