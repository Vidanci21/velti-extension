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
      className="v-alert-banner flex items-center justify-between gap-2"
      role="alert"
      aria-live="assertive"
    >
      <button
        type="button"
        onClick={onOpenGuard}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="v-mono flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-[#E53935] text-[11px] font-bold text-white">
          !
        </span>
        <div className="min-w-0">
          <div className="v-ui flex items-center gap-1.5 text-[11px] font-bold leading-tight text-white">
            <span>DEV DUMP</span>
            <span className="v-mono rounded-[3px] bg-[#170B0B] px-1 py-0.5 text-[10px] text-[#EF4444]">
              −{Math.abs(alert.dumpPct).toFixed(1)}%
            </span>
          </div>
          <div className="v-mono truncate text-[10px] text-[#EAE5DC]">
            {label} · {alert.reason.replaceAll("_", " ")}
          </div>
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={onEmergencyExit}
          className="v-ui rounded-[5px] bg-[#E53935] px-2 py-1 text-[10px] font-bold text-white transition-colors hover:bg-[#EF4444] disabled:opacity-60"
        >
          {busy ? "Exiting..." : "Exit 100%"}
        </button>
        <button
          type="button"
          aria-label="Dismiss dump alert"
          onClick={onDismiss}
          className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[11px] font-bold text-[#EAE5DC] hover:bg-[#4F1C1C]"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
