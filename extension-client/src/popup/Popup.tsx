import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BuildSolanaTransferResponse,
  type BuildTxResponse,
  type ChainBalancesResponse,
  FEE_TIER_CONFIGS,
  type GuardAutoExitEvent,
  type GuardPriceTickEvent,
  type HealthResponse,
  PLATFORM_LABELS,
  REFERRAL_PROGRAM_CONFIG,
  type TradingPlatform,
  type UserStatsResponse,
} from "../../../shared-contracts/api-types";
import { resolveAdapter } from "../adapters";
import { isValidSolanaPublicKey } from "../shared/base58";
import {
  type GuardExecution,
  isHudGuardEventBroadcast,
  type SignedTxResult,
  type WalletStatusData,
} from "../shared/hudProtocol";
import {
  type SignedSolanaTransferResult,
  sendPopupMessage,
  type WalletPreferences,
} from "../shared/popupProtocol";
import { evaluateVaultPassword } from "../wallet/passwordPolicy";
import { GuardAlertBanner } from "./components/GuardAlertBanner";
import { SeedBackupCard } from "./components/SeedBackupCard";
import { TransferPanel } from "./components/TransferPanel";
import { VaultGate } from "./components/VaultGate";
import { VaultHeader } from "./components/VaultHeader";
import { type ExportKind, VaultSettings } from "./components/VaultSettings";
import { getExtensionVersion, isRemoteVersionNewer } from "./versionUtils";

type ThemeMode = "light" | "dark";
const THEME_KEY = "axiom_guard_theme";

const loadTheme = (): ThemeMode => {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
};

const shorten = (addr: string, head = 5, tail = 4): string =>
  addr.length <= head + tail + 3
    ? addr
    : `${addr.slice(0, head)}...${addr.slice(-tail)}`;

const safeUrl = (url: string | null | undefined): string | null => {
  try {
    if (!url) return null;
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
};

const DEFAULT_STATUS: WalletStatusData = {
  exists: false,
  unlocked: false,
  publicKey: null,
  wsConnected: false,
  autoLockState: "disabled",
  activeGuardCount: 0,
  unlockedAt: null,
};

export function Popup(): React.ReactElement {
  const [theme, setTheme] = useState<ThemeMode>(loadTheme);
  const [status, setStatus] = useState<WalletStatusData>(DEFAULT_STATUS);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [stats, setStats] = useState<UserStatsResponse | null>(null);
  const [preferences, setPreferences] = useState<WalletPreferences | null>(
    null,
  );
  const [balances, setBalances] = useState<ChainBalancesResponse | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralInput, setReferralInput] = useState("");
  const [unlockPassword, setUnlockPassword] = useState("");
  const [createdMnemonic, setCreatedMnemonic] = useState<string | null>(null);
  const [transferMode, setTransferMode] = useState<
    "deposit" | "withdraw" | null
  >(null);
  const [sendAsset, setSendAsset] = useState("native");
  const [sendRecipient, setSendRecipient] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [pendingBuild, setPendingBuild] =
    useState<BuildSolanaTransferResponse | null>(null);
  const [lastTxUrl, setLastTxUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportKind, setExportKind] = useState<ExportKind>(null);
  const [exportPassword, setExportPassword] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [ticksByMint, setTicksByMint] = useState<
    Readonly<Record<string, GuardPriceTickEvent>>
  >({});
  const [activeAlert, setActiveAlert] = useState<GuardAutoExitEvent | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<{
    readonly id: number;
    readonly platform: TradingPlatform;
    readonly label: string;
  } | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<
    "address" | "deposit" | "ref" | "secret" | "mnemonic" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [hudBusy, setHudBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const buildSeqRef = useRef(0);
  const localVersion = getExtensionVersion();

  const refreshAll = useCallback(async () => {
    try {
      if (typeof chrome !== "undefined" && chrome.tabs?.query) {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const adapter =
          tab?.id !== undefined && tab.url
            ? new URL(tab.url).protocol === "https:"
              ? resolveAdapter(tab.url)
              : null
            : null;
        setActiveTab(
          adapter && tab?.id !== undefined
            ? {
                id: tab.id,
                platform: adapter.id,
                label: PLATFORM_LABELS[adapter.id],
              }
            : null,
        );
      }
    } catch {
      setActiveTab(null);
    }

    try {
      const nextStatus = await sendPopupMessage<WalletStatusData>({
        type: "GET_WALLET_STATUS",
      });
      setStatus(nextStatus);
      if (nextStatus.unlocked && nextStatus.publicKey) {
        void sendPopupMessage({ type: "TOUCH_ACTIVITY" }).catch(
          () => undefined,
        );
        const prefs = await sendPopupMessage<WalletPreferences>({
          type: "GET_PREFERENCES",
        });
        setPreferences(prefs);
        await Promise.all([
          sendPopupMessage<UserStatsResponse>({
            type: "API_STATS",
            wallet: nextStatus.publicKey,
          })
            .then(setStats)
            .catch(() => undefined),
          sendPopupMessage<ChainBalancesResponse>({
            type: "API_BALANCES",
            wallet: nextStatus.publicKey,
          })
            .then((res) => {
              if (res && Array.isArray(res.balances)) setBalances(res);
            })
            .catch(() => undefined),
        ]);
      } else {
        setPreferences(null);
        setStats(null);
        setBalances(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to reach worker",
      );
    }

    try {
      setHealth(await sendPopupMessage<HealthResponse>({ type: "API_HEALTH" }));
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    return () => clearTimeout(copyTimerRef.current);
  }, [refreshAll]);

  useEffect(() => {
    if (!revealedSecret) return;
    const timer = setTimeout(() => setRevealedSecret(null), 30_000);
    return () => clearTimeout(timer);
  }, [revealedSecret]);

  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
    const onMsg = (msg: unknown, sender: chrome.runtime.MessageSender) => {
      if (
        sender.id !== chrome.runtime.id ||
        sender.tab ||
        !isHudGuardEventBroadcast(msg)
      )
        return;
      const ev = msg.event;
      if (ev.type === "PRICE_TICK") {
        setTicksByMint((p) => ({ ...p, [ev.mint]: ev as GuardPriceTickEvent }));
      } else if (ev.type === "EXECUTE_AUTO_EXIT") {
        setActiveAlert(ev as GuardAutoExitEvent);
      } else if (ev.type === "FIRE_ARMED_EXIT") {
        const exec = msg.execution as GuardExecution | undefined;
        setActiveAlert({
          type: "EXECUTE_AUTO_EXIT",
          alertId: ev.alertId,
          wallet: ev.wallet,
          mint: ev.mint,
          platform: ev.platform,
          reason: ev.reason,
          triggerDetail: ev.triggerDetail,
          dumpPct: ev.dumpPct,
          currentPriceUsd: ev.currentPriceUsd,
          sellPct: 100,
          unsignedTxBase64: "",
          recentBlockhash: "",
          timestamp: ev.timestamp,
        });
        if (exec?.status === "signed") {
          setNoticeMsg(`Armed exit signed for ${shorten(ev.mint)}`);
        }
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, []);

  const copyValue = (
    value: string,
    target: "address" | "deposit" | "ref" | "secret" | "mnemonic",
  ) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedTarget(target);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedTarget(null), 1500);
    });
  };

  const clearPending = () => {
    buildSeqRef.current += 1;
    setPendingBuild(null);
    setLastTxUrl(null);
  };

  const runAction = async (fn: () => Promise<void>, fallbackErr: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : fallbackErr);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVault = (event: React.FormEvent) => {
    event.preventDefault();
    const check = evaluateVaultPassword(password);
    if (!check.valid) return setErrorMsg(check.error ?? "Weak password.");
    if (password !== confirmPassword)
      return setErrorMsg("Passwords do not match.");
    const ref = referralInput.trim().toUpperCase();
    if (ref.length > 0 && !/^[A-Za-z0-9_-]{1,64}$/.test(ref))
      return setErrorMsg("Invalid referral code.");
    void runAction(async () => {
      const created = await sendPopupMessage<{
        publicKey: string | null;
        mnemonic?: string;
      }>({ type: "CREATE_WALLET", password });
      if (created.mnemonic) setCreatedMnemonic(created.mnemonic);
      const prefs = await sendPopupMessage<WalletPreferences>({
        type: "GET_PREFERENCES",
      });
      await sendPopupMessage({
        type: "SAVE_PREFERENCES",
        preferences: { ...prefs, referralCode: ref || undefined },
      });
      if (created.publicKey) {
        await sendPopupMessage({
          type: "API_REGISTER",
          body: {
            wallet: created.publicKey,
            referralCodeUsed: ref || undefined,
          },
        }).catch(() => undefined);
      }
      setPassword("");
      setConfirmPassword("");
      setNoticeMsg("Isolated SOL vault encrypted locally.");
      await refreshAll();
    }, "Vault creation failed");
  };

  const handleUnlockVault = (event: React.FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await sendPopupMessage({
        type: "UNLOCK_WALLET",
        password: unlockPassword,
      });
      setUnlockPassword("");
      await refreshAll();
    }, "Unable to unlock vault.");
  };

  const handleLock = () => {
    setErrorMsg(null);
    setRevealedSecret(null);
    setCreatedMnemonic(null);
    setExportKind(null);
    setExportPassword("");
    setSettingsOpen(false);
    setTransferMode(null);
    clearPending();
    void sendPopupMessage({ type: "LOCK_WALLET" })
      .then(refreshAll)
      .catch((err) =>
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to lock vault",
        ),
      );
  };

  const handleResetVault = () => {
    clearPending();
    void runAction(async () => {
      await sendPopupMessage({ type: "DELETE_WALLET" });
      setUnlockPassword("");
      setRevealedSecret(null);
      setCreatedMnemonic(null);
      setSettingsOpen(false);
      setTransferMode(null);
      setStats(null);
      setBalances(null);
      await refreshAll();
      setNoticeMsg("Vault reset. Create a new isolated SOL vault to continue.");
    }, "Unable to reset vault");
  };

  const handleToggleHud = () => {
    if (!activeTab) return;
    setErrorMsg(null);
    setHudBusy(true);
    const open = Boolean(
      status.hudActive && status.activeHudTabId === activeTab.id,
    );
    void sendPopupMessage<{
      hudActive: boolean;
      activeHudTabId: number | null;
    }>({
      type: "SET_HUD_ACTIVE",
      active: !open,
      tabId: activeTab.id,
    })
      .then((res) =>
        setStatus((prev) => ({
          ...prev,
          hudActive: res?.hudActive ?? !open,
          activeHudTabId: res?.activeHudTabId ?? (!open ? activeTab.id : null),
        })),
      )
      .catch((err) =>
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to update HUD",
        ),
      )
      .finally(() => setHudBusy(false));
  };

  const handleBuildTransfer = () => {
    if (!status.publicKey) return;
    const recipient = sendRecipient.trim();
    if (!isValidSolanaPublicKey(recipient))
      return setErrorMsg("Enter a valid Solana recipient address.");
    const amountHuman = sendAmount.trim();
    if (
      !/^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(amountHuman) ||
      !/[1-9]/.test(amountHuman)
    )
      return setErrorMsg("Enter a valid positive amount.");
    const seq = ++buildSeqRef.current;
    void runAction(async () => {
      const built = await sendPopupMessage<BuildSolanaTransferResponse>({
        type: "API_SOL_BUILD_TRANSFER",
        body: {
          wallet: status.publicKey!,
          recipient,
          amountHuman,
          ...(sendAsset !== "native" ? { tokenMint: sendAsset } : {}),
          priorityFeeLamports: preferences?.priorityFeeLamports ?? 0,
        },
      });
      if (seq === buildSeqRef.current) {
        setPendingBuild(built);
        setLastTxUrl(null);
      }
    }, "Unable to build transfer");
  };

  const handleConfirmTransfer = () => {
    if (!pendingBuild) return;
    const reqId = pendingBuild.requestId;
    void runAction(async () => {
      const res = await sendPopupMessage<SignedSolanaTransferResult>({
        type: "SIGN_AND_SEND_SOL_TRANSFER",
        requestId: reqId,
      });
      setPendingBuild(null);
      setSendAmount("");
      setLastTxUrl(safeUrl(res.explorerUrl));
      setNoticeMsg(
        `Solana transfer ${shorten(res.txSignature, 6, 6)} ${res.confirmed ? "confirmed" : "submitted"} (${res.mode.toUpperCase()}).`,
      );
      await refreshAll();
    }, "Solana transfer failed");
  };

  const handleEmergencyExit = (
    mint: string,
    platform: TradingPlatform = "axiom",
  ) => {
    if (!status.publicKey || !isValidSolanaPublicKey(mint)) return;
    void runAction(async () => {
      const built = await sendPopupMessage<BuildTxResponse>({
        type: "API_BUILD_TX",
        body: {
          wallet: status.publicKey!,
          mint,
          side: "sell",
          platform,
          sellPct: 100,
          slippageBps: preferences?.slippageBps ?? 100,
          priorityFeeLamports: preferences?.priorityFeeLamports ?? 0,
          jitoTipLamports: preferences?.jitoTipLamports ?? 0,
          referralCode: preferences?.referralCode,
        },
      });
      const signed = await sendPopupMessage<SignedTxResult>({
        type: "SIGN_AND_SEND_TX",
        requestId: built.requestId,
        mint: built.mint,
        side: built.side,
        platform: built.platform,
        grossVolumeUsd: built.feeBreakdown.grossVolumeUsd,
        appliedTierBps: built.feeBreakdown.appliedTierBps,
        feeUsd: built.feeBreakdown.protocolFeeUsd,
        unsignedTxBase64: built.unsignedTxBase64,
        mode: built.mode,
      });
      if (activeAlert?.mint === mint) setActiveAlert(null);
      setNoticeMsg(
        `Emergency Exit 100% signed (${signed.mode.toUpperCase()}) · ${shorten(signed.signature, 6, 4)}`,
      );
      await refreshAll();
    }, "Emergency exit failed");
  };

  const handleSavePrefs = (patch: Partial<WalletPreferences>) => {
    if (!preferences) return;
    void runAction(async () => {
      const next: WalletPreferences = { ...preferences, ...patch };
      await sendPopupMessage({ type: "SAVE_PREFERENCES", preferences: next });
      setPreferences(next);
      if (patch.autoLockMinutes !== undefined) {
        setStatus((p) => ({ ...p, autoLockMinutes: patch.autoLockMinutes }));
      }
      setNoticeMsg("Vault preferences saved.");
    }, "Unable to save preferences");
  };

  const handleExportSecret = (event: React.FormEvent) => {
    event.preventDefault();
    if (!exportKind) return;
    void runAction(async () => {
      const secret = await sendPopupMessage<string>({
        type:
          exportKind === "mnemonic" ? "EXPORT_MNEMONIC" : "EXPORT_PRIVATE_KEY",
        password: exportPassword,
      });
      setRevealedSecret(secret);
      setExportPassword("");
    }, "Incorrect password for secret export.");
  };

  const isUnlocked =
    status.exists && status.unlocked && Boolean(status.publicKey);
  const guardStatus = activeAlert
    ? "DUMP"
    : status.activeGuardCount > 0
      ? "ARMED"
      : "OFF";
  const nativeSol = balances?.balances.find((b) => b.isNative);
  const solBalance = nativeSol
    ? Number(nativeSol.uiBalance).toFixed(4)
    : "0.0000";
  const currentTier = stats?.currentTier ?? FEE_TIER_CONFIGS[0]!;
  const nextTier = stats?.nextTier ?? null;
  const volUsd = stats?.cumulativeVolumeUsd ?? 0;
  const tierProgress = nextTier
    ? Math.min(
        100,
        Math.max(
          4,
          ((volUsd - currentTier.minVolumeUsd) /
            Math.max(1, nextTier.minVolumeUsd - currentTier.minVolumeUsd)) *
            100,
        ),
      )
    : 100;
  const hudOpen = Boolean(
    activeTab && status.hudActive && status.activeHudTabId === activeTab.id,
  );
  const positions = [
    ...Object.values(ticksByMint).map((t) => ({
      mint: t.mint,
      label: shorten(t.mint, 5, 4),
      detail: `PnL ${t.pnlPct >= 0 ? "+" : ""}${t.pnlPct.toFixed(1)}% · Dev ${t.devHoldingPct.toFixed(1)}%`,
      up: t.pnlPct >= 0,
    })),
    ...(balances?.balances ?? [])
      .filter((b) => !b.isNative && b.address && Number(b.uiBalance) > 0)
      .filter((b) => !(b.address! in ticksByMint))
      .map((b) => ({
        mint: b.address!,
        label: b.symbol,
        detail: `${b.uiBalance} ($${b.valueUsd.toFixed(2)})`,
        up: true,
      })),
  ];

  return (
    <div
      className={`ag-popup-shell ${theme === "dark" ? "theme-dark" : "theme-light"} ${activeAlert ? "ag-popup-shell-alert" : ""} text-[12px]`}
    >
      <VaultHeader
        unlocked={isUnlocked}
        publicKey={status.publicKey}
        guardStatus={guardStatus}
        activeGuardCount={status.activeGuardCount}
        theme={theme}
        copiedAddress={copiedTarget === "address"}
        busy={busy}
        onCopyAddress={() =>
          status.publicKey && copyValue(status.publicKey, "address")
        }
        onToggleTheme={() => {
          const next = theme === "light" ? "dark" : "light";
          try {
            localStorage.setItem(THEME_KEY, next);
          } catch {
            /* ignore */
          }
          setTheme(next);
        }}
        onLock={handleLock}
      />

      {isUnlocked && activeAlert && (
        <GuardAlertBanner
          alert={activeAlert}
          busy={busy}
          onEmergencyExit={() =>
            handleEmergencyExit(activeAlert.mint, activeAlert.platform)
          }
          onOpenGuard={() => setSettingsOpen(false)}
          onDismiss={() => setActiveAlert(null)}
        />
      )}

      <main className="ag-scroll space-y-2.5">
        {isUnlocked &&
          !updateDismissed &&
          health &&
          isRemoteVersionNewer(localVersion, health.version) && (
            <div className="ag-subpanel flex items-center justify-between px-3 py-1.5 text-[10px]">
              <span className="font-semibold" style={{ color: "var(--ac-tx)" }}>
                Update available: v{health.version}
              </span>
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                className="font-bold underline"
                style={{ color: "var(--tx2)" }}
              >
                Dismiss
              </button>
            </div>
          )}

        {errorMsg && (
          <div
            className="rounded-2xl border px-3 py-2 text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--exit-bg)",
              borderColor: "var(--exit-bevel)",
              color: "var(--high)",
            }}
          >
            {errorMsg}
          </div>
        )}
        {noticeMsg && (
          <div
            className="rounded-2xl border px-3 py-2 text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--ac-soft)",
              borderColor: "var(--line)",
              color: "var(--ac-tx)",
            }}
          >
            {noticeMsg}
          </div>
        )}

        {!isUnlocked ? (
          <VaultGate
            status={status}
            password={password}
            confirmPassword={confirmPassword}
            referralInput={referralInput}
            unlockPassword={unlockPassword}
            busy={busy}
            onChangePassword={setPassword}
            onChangeConfirmPassword={setConfirmPassword}
            onChangeReferralInput={setReferralInput}
            onChangeUnlockPassword={setUnlockPassword}
            onCreateVault={handleCreateVault}
            onUnlockVault={handleUnlockVault}
            onResetVault={handleResetVault}
          />
        ) : createdMnemonic ? (
          <SeedBackupCard
            mnemonic={createdMnemonic}
            copied={copiedTarget === "mnemonic"}
            onCopy={() => copyValue(createdMnemonic, "mnemonic")}
            onConfirmSaved={() => setCreatedMnemonic(null)}
          />
        ) : (
          <>
            <div className="ag-subpanel flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-[11px] font-extrabold">
                  {activeTab
                    ? `${activeTab.label} · ${hudOpen ? "HUD Active" : "HUD Closed"}`
                    : "Tactical HUD"}
                </div>
                <div className="text-[9px]" style={{ color: "var(--tx2)" }}>
                  {activeTab
                    ? "On-chart Tactical Rail & Bundle X-Ray"
                    : "Open Axiom, GMGN, Fomo, Terminal, or Photon"}
                </div>
              </div>
              <button
                type="button"
                disabled={!activeTab || hudBusy}
                onClick={handleToggleHud}
                className={`shrink-0 px-3 py-1 text-[10px] font-extrabold disabled:opacity-45 ${
                  hudOpen ? "ag-btn" : "ag-btn-primary"
                }`}
              >
                {hudOpen ? "Hide HUD" : "Open HUD"}
              </button>
            </div>

            <div className="ag-card space-y-3 p-3.5">
              <div className="flex items-start justify-between">
                <div>
                  <div
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--tx3)" }}
                  >
                    SOL Vault Balance
                  </div>
                  <div className="ag-mono mt-0.5 text-[28px] font-extrabold leading-none">
                    {solBalance} SOL
                  </div>
                  <div
                    className="ag-mono mt-1 text-[11px] font-semibold"
                    style={{ color: "var(--tx2)" }}
                  >
                    ${(balances?.totalUsd ?? 0).toFixed(2)} USD
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void refreshAll()}
                  className="ag-btn px-2.5 py-1 text-[10px] font-bold"
                >
                  Refresh
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    clearPending();
                    setTransferMode((m) =>
                      m === "deposit" ? null : "deposit",
                    );
                  }}
                  className="ag-btn-primary py-2 text-[11px] font-extrabold"
                >
                  Deposit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    clearPending();
                    setTransferMode((m) =>
                      m === "withdraw" ? null : "withdraw",
                    );
                  }}
                  className="ag-btn py-2 text-[11px] font-extrabold"
                >
                  Withdraw
                </button>
              </div>
            </div>

            {transferMode && status.publicKey && (
              <TransferPanel
                mode={transferMode}
                walletAddress={status.publicKey}
                balances={balances?.balances ?? []}
                selectedAsset={sendAsset}
                recipient={sendRecipient}
                amount={sendAmount}
                pendingBuild={pendingBuild}
                lastTxUrl={lastTxUrl}
                copiedDeposit={copiedTarget === "deposit"}
                busy={busy}
                onCopyDeposit={() =>
                  status.publicKey && copyValue(status.publicKey, "deposit")
                }
                onChangeAsset={setSendAsset}
                onChangeRecipient={setSendRecipient}
                onChangeAmount={setSendAmount}
                onBuildTransfer={handleBuildTransfer}
                onConfirmTransfer={handleConfirmTransfer}
                onCancelPending={clearPending}
                onClose={() => {
                  clearPending();
                  setTransferMode(null);
                }}
              />
            )}

            <div className="ag-card space-y-2 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <div
                    className="text-[10px] font-bold uppercase"
                    style={{ color: "var(--low)" }}
                  >
                    Lifetime Savings
                  </div>
                  <div
                    className="ag-mono text-[20px] font-extrabold leading-tight"
                    style={{ color: "var(--low)" }}
                  >
                    ${(stats?.totalSavedUsd ?? 0).toFixed(2)}
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className="ag-mono rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                    style={{
                      backgroundColor: "var(--ac-soft)",
                      color: "var(--ac-tx)",
                    }}
                  >
                    {currentTier.code} · {currentTier.bps} bps
                  </span>
                  <div
                    className="mt-1 text-[9px]"
                    style={{ color: "var(--tx2)" }}
                  >
                    {nextTier
                      ? `${nextTier.code}: $${nextTier.minVolumeUsd.toLocaleString()}`
                      : "Whale Max Tier"}
                  </div>
                </div>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--s3)" }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${tierProgress}%`,
                    backgroundColor: "var(--ac)",
                  }}
                />
              </div>
              <div className="ag-subpanel flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10px]">
                <div className="min-w-0">
                  <span
                    className="ag-mono font-extrabold"
                    style={{ color: "var(--ac-tx)" }}
                  >
                    {stats?.referralCode ?? "—"}
                  </span>{" "}
                  <span style={{ color: "var(--tx2)" }}>
                    · {REFERRAL_PROGRAM_CONFIG.earlySharePct}%/
                    {REFERRAL_PROGRAM_CONFIG.earlyWindowDays}d →{" "}
                    {REFERRAL_PROGRAM_CONFIG.lifetimeSharePct}%
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!stats?.referralCode}
                  onClick={() =>
                    stats?.referralCode &&
                    copyValue(
                      `https://velti.fun/?ref=${stats.referralCode}`,
                      "ref",
                    )
                  }
                  className="ag-btn shrink-0 px-2 py-0.5 text-[10px] font-bold disabled:opacity-45"
                >
                  {copiedTarget === "ref" ? "Copied" : "Copy Ref"}
                </button>
              </div>
            </div>

            <div className="ag-card space-y-2 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold">
                  Guarded Positions ({status.activeGuardCount})
                </span>
                <span
                  className="ag-mono text-[9px] font-bold"
                  style={{
                    color: status.wsConnected ? "var(--low)" : "var(--tx3)",
                  }}
                >
                  {status.wsConnected ? "WS Live" : "WS Standby"}
                </span>
              </div>
              {positions.length > 0 ? (
                <div className="space-y-1.5">
                  {positions.map((pos) => (
                    <div
                      key={pos.mint}
                      className="ag-trow flex items-center justify-between gap-2 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="ag-mono truncate text-[11px] font-bold">
                          {pos.label}
                        </div>
                        <div
                          className="ag-mono truncate text-[9px]"
                          style={{
                            color: pos.up ? "var(--low)" : "var(--high)",
                          }}
                        >
                          {pos.detail}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleEmergencyExit(pos.mint)}
                        className="ag-btn-danger shrink-0 px-2 py-1 text-[10px] font-extrabold disabled:opacity-50"
                      >
                        ⚡ Exit 100%
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  className="ag-subpanel p-2.5 text-center text-[10px]"
                  style={{ color: "var(--tx2)" }}
                >
                  {status.activeGuardCount > 0
                    ? `${status.activeGuardCount} active guard session(s) streaming.`
                    : "No active guarded positions. Arm Anti-Rug in terminal HUD."}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className="ag-btn flex w-full items-center justify-between px-3 py-2 text-[11px] font-extrabold"
            >
              <span>Settings, Backup &amp; Security</span>
              <span>{settingsOpen ? "Hide" : "Open"}</span>
            </button>

            {settingsOpen && (
              <VaultSettings
                status={status}
                preferences={preferences}
                health={health}
                localVersion={localVersion}
                busy={busy}
                exportKind={exportKind}
                exportPassword={exportPassword}
                revealedSecret={revealedSecret}
                copiedSecret={copiedTarget === "secret"}
                onSavePrefs={handleSavePrefs}
                onChangeExportKind={(kind) => {
                  setExportKind(kind);
                  setErrorMsg(null);
                }}
                onChangeExportPassword={setExportPassword}
                onExportSecret={handleExportSecret}
                onCopySecret={(val) => copyValue(val, "secret")}
                onHideSecret={() => setRevealedSecret(null)}
                onResetVault={handleResetVault}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
