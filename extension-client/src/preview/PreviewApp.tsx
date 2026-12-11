import type React from "react";
import { useState } from "react";
import {
  FEE_TIER_CONFIGS,
  type GuardAutoExitEvent,
  REFERRAL_PROGRAM_CONFIG,
} from "../../../shared-contracts/api-types";
import { HUD_STYLES } from "../content/hudStyles";
import { GuardAlertBanner } from "../popup/components/GuardAlertBanner";
import { VaultHeader } from "../popup/components/VaultHeader";
import { VaultSettings } from "../popup/components/VaultSettings";

const DEMO_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const DEMO_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const DEMO_ALERT: GuardAutoExitEvent = {
  type: "EXECUTE_AUTO_EXIT",
  alertId: "demo-alert-1",
  wallet: DEMO_WALLET,
  mint: DEMO_MINT,
  platform: "axiom",
  reason: "DEV_OR_BUNDLE_DUMP",
  triggerDetail: "Creator wallet dumped 42.4% of tracked supply",
  dumpPct: 42.4,
  currentPriceUsd: 0.0000163,
  sellPct: 100,
  unsignedTxBase64: "",
  recentBlockhash: "",
  timestamp: new Date().toISOString(),
};

function PopupPreviewFrame({
  theme,
  alertActive,
}: {
  readonly theme: "light" | "dark";
  readonly alertActive: boolean;
}): React.ReactElement {
  return (
    <div
      className={`ag-popup-shell ${theme === "dark" ? "theme-dark" : "theme-light"} ${alertActive ? "ag-popup-shell-alert" : ""} rounded-[20px] border border-[#2d3038] text-[12px] shadow-2xl`}
    >
      <VaultHeader
        unlocked={true}
        publicKey={DEMO_WALLET}
        guardStatus={alertActive ? "DUMP" : "ARMED"}
        activeGuardCount={1}
        theme={theme}
        copiedAddress={false}
        busy={false}
        onCopyAddress={() => undefined}
        onToggleTheme={() => undefined}
        onLock={() => undefined}
      />
      {alertActive && (
        <GuardAlertBanner
          alert={DEMO_ALERT}
          tokenSymbol="BONK"
          busy={false}
          onEmergencyExit={() => undefined}
          onOpenGuard={() => undefined}
          onDismiss={() => undefined}
        />
      )}
      <main className="ag-scroll space-y-2.5">
        <div className="ag-card space-y-2 p-3.5">
          <div
            className="text-[10px] font-bold uppercase"
            style={{ color: "var(--tx3)" }}
          >
            SOL Vault Balance
          </div>
          <div className="ag-mono text-[28px] font-extrabold leading-none">
            4.8250 SOL
          </div>
          <div className="text-[10px]" style={{ color: "var(--tx2)" }}>
            Tier: {FEE_TIER_CONFIGS[1]!.code} ({FEE_TIER_CONFIGS[1]!.bps} bps) ·{" "}
            {REFERRAL_PROGRAM_CONFIG.earlySharePct}%/
            {REFERRAL_PROGRAM_CONFIG.earlyWindowDays}d →{" "}
            {REFERRAL_PROGRAM_CONFIG.lifetimeSharePct}%
          </div>
        </div>
        <VaultSettings
          status={{
            exists: true,
            unlocked: true,
            publicKey: DEMO_WALLET,
            hasMnemonic: true,
            wsConnected: true,
            autoLockMinutes: 15,
            autoLockState: "armed",
            activeGuardCount: 1,
            unlockedAt: Date.now(),
          }}
          preferences={{
            slippageBps: 100,
            priorityFeeLamports: 100_000,
            jitoTipLamports: 100_000,
            autoLockMinutes: 15,
          }}
          health={{
            status: "ok",
            service: "velti",
            version: "2.0.0",
            mode: "live",
            uptimeSec: 3600,
            postgres: "connected",
            redis: "connected",
            activeWsSessions: 14,
            timestamp: new Date().toISOString(),
          }}
          localVersion="2.0.0"
          busy={false}
          exportKind={null}
          exportPassword=""
          revealedSecret={null}
          copiedSecret={false}
          onSavePrefs={() => undefined}
          onChangeExportKind={() => undefined}
          onChangeExportPassword={() => undefined}
          onExportSecret={(e) => e.preventDefault()}
          onCopySecret={() => undefined}
          onHideSecret={() => undefined}
          onResetVault={() => undefined}
        />
      </main>
    </div>
  );
}

export function PreviewApp(): React.ReactElement {
  const [alertActive, setAlertActive] = useState(false);

  return (
    <div className="min-h-screen bg-[#07090d] p-6 text-[#f1f5f9]">
      <style>{HUD_STYLES}</style>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e2430] pb-4">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              Velti — Ceramic UI Preview
            </h1>
            <p className="text-xs text-[#94a3b8]">
              Minimal SOL Vault Popup (Porcelain Light &amp; Obsidian Dark)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAlertActive((v) => !v)}
            className="rounded-lg border border-[#ff5a43]/40 bg-[#ff5a43]/10 px-3 py-1.5 text-xs font-extrabold text-[#ffb3a7]"
          >
            {alertActive ? "DEV DUMP: ON" : "Trigger DEV DUMP"}
          </button>
        </div>

        <div className="flex flex-wrap justify-center gap-8">
          <PopupPreviewFrame theme="light" alertActive={alertActive} />
          <PopupPreviewFrame theme="dark" alertActive={alertActive} />
        </div>
      </div>
    </div>
  );
}
