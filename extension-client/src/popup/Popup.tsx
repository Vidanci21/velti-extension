import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BuildSolanaTransferResponse,
  type BuildTxResponse,
  type ChainBalancesResponse,
  type GuardAutoExitEvent,
  type GuardPriceTickEvent,
  PLATFORM_LABELS,
  type TradingPlatform,
  type UserStatsResponse,
} from "../../../shared-contracts/api-types";
import { resolveAdapter } from "../adapters";
import { isValidSolanaPublicKey } from "../shared/base58";
import {
  DEFAULT_HUD_LAYOUT,
  DEFAULT_HUD_SETTINGS,
  HUD_SETTINGS_KEY,
  type HudTradeSettings,
  loadHudLayout,
  loadHudSettings,
  sanitizeHudSettings,
  saveHudLayout,
  saveHudSettings,
  slippagePctToBps,
} from "../shared/hudConfig";
import {
  type GuardExecution,
  isHudGuardEventBroadcast,
  isHudSessionStateBroadcast,
  PAPER_STORAGE_KEY,
  type PaperStateSnapshot,
  type PaperTradeResult,
  type SignedTxResult,
  type WalletStatusData,
} from "../shared/hudProtocol";
import {
  type SignedSolanaTransferResult,
  sendPopupMessage,
  TRADE_HISTORY_STORAGE_KEY,
  type TradeHistoryEntry,
  type WalletPreferences,
} from "../shared/popupProtocol";
import { evaluateVaultPassword } from "../wallet/passwordPolicy";
import { GuardAlertBanner } from "./components/GuardAlertBanner";
import type { BalanceCurrencyMode } from "./components/OdometerBalance";
import { OnboardingScreen } from "./components/onboarding/OnboardingScreen";
import { AssetDetailScreen } from "./components/screens/AssetDetailScreen";
import { CreatePasswordScreen } from "./components/screens/CreatePasswordScreen";
import {
  type DashboardAssetItem,
  DashboardScreen,
} from "./components/screens/DashboardScreen";
import { DepositScreen } from "./components/screens/DepositScreen";
import { FeeTierScreen } from "./components/screens/FeeTierScreen";
import { HistoryScreen } from "./components/screens/HistoryScreen";
import { ImportWalletScreen } from "./components/screens/ImportWalletScreen";
import { RecoveryPhraseScreen } from "./components/screens/RecoveryPhraseScreen";
import { SettingsScreen } from "./components/screens/SettingsScreen";
import { UnlockVaultScreen } from "./components/screens/UnlockVaultScreen";
import { WithdrawScreen } from "./components/screens/WithdrawScreen";
import type { ExportKind } from "./components/VaultSettings";
import {
  loadVeltiUiSettings,
  loadVeltiUiSettingsSync,
  saveVeltiUiSettings,
  type VeltiUiSettings,
} from "./utils/veltiSettings";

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

type OnboardingRoute =
  | "onboarding"
  | "create-password"
  | "import-wallet"
  | "import-password";

type AppRoute =
  | "dashboard"
  | "fee-tier"
  | "history"
  | "asset-detail"
  | "deposit"
  | "withdraw"
  | "settings";

export interface PopupProps {
  readonly onImportWallet?: () => void;
}

export function Popup({ onImportWallet }: PopupProps = {}): React.ReactElement {
  const [status, setStatus] = useState<WalletStatusData>(DEFAULT_STATUS);
  const [onboardingRoute, setOnboardingRoute] =
    useState<OnboardingRoute>("onboarding");
  const [appRoute, setAppRoute] = useState<AppRoute>("dashboard");
  const [selectedAssetDetail, setSelectedAssetDetail] =
    useState<DashboardAssetItem | null>(null);
  const [currencyMode, setCurrencyMode] = useState<BalanceCurrencyMode>("USD");
  const [uiSettings, setUiSettings] = useState<VeltiUiSettings>(
    loadVeltiUiSettingsSync,
  );
  const [hudSettings, setHudSettings] =
    useState<HudTradeSettings>(DEFAULT_HUD_SETTINGS);

  const [stats, setStats] = useState<UserStatsResponse | null>(null);
  const [preferences, setPreferences] = useState<WalletPreferences | null>(
    null,
  );
  const [balances, setBalances] = useState<ChainBalancesResponse | null>(null);
  const [paperState, setPaperState] = useState<PaperStateSnapshot | null>(null);
  const [tradeHistory, setTradeHistory] = useState<
    readonly TradeHistoryEntry[]
  >([]);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pendingImportSecret, setPendingImportSecret] = useState<string | null>(
    null,
  );
  const [unlockPassword, setUnlockPassword] = useState("");
  const [createdMnemonic, setCreatedMnemonic] = useState<string | null>(null);

  const [sendAsset, setSendAsset] = useState("native");
  const [sendRecipient, setSendRecipient] = useState("");
  const [sendAmount, setSendAmount] = useState("");
  const [pendingBuild, setPendingBuild] =
    useState<BuildSolanaTransferResponse | null>(null);
  const [lastTxUrl, setLastTxUrl] = useState<string | null>(null);

  const [exportKind, setExportKind] = useState<ExportKind>(null);
  const [exportPassword, setExportPassword] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const [, setTicksByMint] = useState<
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
    "address" | "deposit" | "secret" | "mnemonic" | null
  >(null);

  const [busy, setBusy] = useState(false);
  const [hudBusy, setHudBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const buildSeqRef = useRef(0);
  const walletPubKeyRef = useRef<string | null>(null);
  walletPubKeyRef.current =
    status.unlocked && status.publicKey ? status.publicKey : null;

  useEffect(() => {
    let active = true;
    void loadVeltiUiSettings().then((loaded) => {
      if (active) setUiSettings(loaded);
    });
    void loadHudSettings().then((loaded) => {
      if (active) setHudSettings(loaded);
    });
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (!active || area !== "local") return;
      if (HUD_SETTINGS_KEY in changes) {
        setHudSettings(
          sanitizeHudSettings(changes[HUD_SETTINGS_KEY]?.newValue),
        );
      }
      if (PAPER_STORAGE_KEY in changes) {
        void sendPopupMessage<PaperStateSnapshot>({ type: "GET_PAPER_STATE" })
          .then((snap) => {
            if (active && snap) setPaperState(snap);
          })
          .catch(() => undefined);
        const pk = walletPubKeyRef.current;
        if (pk) {
          void sendPopupMessage<ChainBalancesResponse>({
            type: "API_BALANCES",
            wallet: pk,
          })
            .then((res) => {
              if (active && res && Array.isArray(res.balances))
                setBalances(res);
            })
            .catch(() => undefined);
          void sendPopupMessage<UserStatsResponse>({
            type: "API_STATS",
            wallet: pk,
          })
            .then((st) => {
              if (active && st) setStats(st);
            })
            .catch(() => undefined);
        }
      }
      if (TRADE_HISTORY_STORAGE_KEY in changes) {
        void sendPopupMessage<readonly TradeHistoryEntry[]>({
          type: "GET_TRADE_HISTORY",
        })
          .then((items) => {
            if (active && Array.isArray(items)) setTradeHistory(items);
          })
          .catch(() => undefined);
      }
    };
    const stEv =
      typeof chrome !== "undefined" ? chrome.storage?.onChanged : undefined;
    stEv?.addListener(onChanged);
    return () => {
      active = false;
      stEv?.removeListener(onChanged);
    };
  }, []);

  const handleUpdateHudSettings = useCallback(
    (patch: Partial<HudTradeSettings>) => {
      setHudSettings((prev) => {
        const next: HudTradeSettings = { ...prev, ...patch };
        void saveHudSettings(next);
        return next;
      });
    },
    [],
  );

  const handleUpdateUiSettings = useCallback(
    (patch: Partial<VeltiUiSettings>) => {
      setUiSettings((prev) => {
        const next: VeltiUiSettings = { ...prev, ...patch };
        void saveVeltiUiSettings(next);
        return next;
      });
    },
    [],
  );

  const clearPending = useCallback(() => {
    buildSeqRef.current += 1;
    setPendingBuild(null);
    setLastTxUrl(null);
  }, []);

  const goBackToDashboard = useCallback(() => {
    clearPending();
    setErrorMsg(null);
    setNoticeMsg(null);
    setRevealedSecret(null);
    setExportKind(null);
    setExportPassword("");
    setAppRoute("dashboard");
  }, [clearPending]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (exportKind !== null) {
        setRevealedSecret(null);
        setExportKind(null);
        setExportPassword("");
        return;
      }
      if (appRoute !== "dashboard") {
        goBackToDashboard();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appRoute, exportKind, goBackToDashboard]);

  const resolveCurrentTerminalTab = useCallback(async () => {
    try {
      if (typeof chrome !== "undefined" && chrome.tabs?.query) {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const target =
          tab ??
          (
            await chrome.tabs.query({
              active: true,
              lastFocusedWindow: true,
            })
          )[0];
        const adapter =
          target?.id !== undefined && target.url
            ? new URL(target.url).protocol === "https:"
              ? resolveAdapter(target.url)
              : null
            : null;
        const resolved =
          adapter && target?.id !== undefined
            ? {
                id: target.id,
                platform: adapter.id,
                label: PLATFORM_LABELS[adapter.id],
              }
            : null;
        setActiveTab(resolved);
        return resolved;
      }
    } catch {
      setActiveTab(null);
    }
    return null;
  }, []);

  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.tabs) return;
    const onTabChange = () => {
      void resolveCurrentTerminalTab();
    };
    chrome.tabs.onActivated?.addListener(onTabChange);
    chrome.tabs.onUpdated?.addListener(onTabChange);
    chrome.windows?.onFocusChanged?.addListener(onTabChange);
    return () => {
      chrome.tabs.onActivated?.removeListener(onTabChange);
      chrome.tabs.onUpdated?.removeListener(onTabChange);
      chrome.windows?.onFocusChanged?.removeListener(onTabChange);
    };
  }, [resolveCurrentTerminalTab]);

  const refreshAll = useCallback(async () => {
    await resolveCurrentTerminalTab();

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
          sendPopupMessage<PaperStateSnapshot>({
            type: "GET_PAPER_STATE",
          })
            .then((snap) => {
              if (snap) setPaperState(snap);
            })
            .catch(() => undefined),
          sendPopupMessage<readonly TradeHistoryEntry[]>({
            type: "GET_TRADE_HISTORY",
          })
            .then((items) => {
              if (Array.isArray(items)) setTradeHistory(items);
            })
            .catch(() => undefined),
        ]);
      } else {
        setPreferences(null);
        setStats(null);
        setBalances(null);
        setTradeHistory([]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to reach worker",
      );
    }

    void sendPopupMessage({ type: "API_HEALTH" }).catch(() => undefined);
  }, [resolveCurrentTerminalTab]);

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
      if (sender.id !== chrome.runtime.id || sender.tab) return;
      if (isHudSessionStateBroadcast(msg)) {
        setStatus((prev) => ({
          ...prev,
          unlocked: msg.unlocked,
          hudActive: msg.hudActive,
          ...(msg.hudActive ? {} : { activeHudTabId: null }),
        }));
        if (!msg.unlocked) {
          setRevealedSecret(null);
          setExportPassword("");
          setExportKind(null);
          setCreatedMnemonic(null);
          setBalances(null);
          setStats(null);
          setTradeHistory([]);
          setPendingBuild(null);
          setActiveAlert(null);
        }
        return;
      }
      if (!isHudGuardEventBroadcast(msg)) return;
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
    target: "address" | "deposit" | "secret" | "mnemonic",
  ) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedTarget(target);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedTarget(null), 1500);
    });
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

    void runAction(async () => {
      const created = await sendPopupMessage<{
        publicKey: string | null;
        mnemonic?: string;
      }>({ type: "CREATE_WALLET", password });
      if (created.mnemonic) setCreatedMnemonic(created.mnemonic);
      if (created.publicKey) {
        await sendPopupMessage({
          type: "API_REGISTER",
          body: { wallet: created.publicKey },
        }).catch(() => undefined);
      }
      setPassword("");
      setConfirmPassword("");
      setAppRoute("dashboard");
      await refreshAll();
    }, "Vault creation failed");
  };

  const handleImportWithPassword = (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingImportSecret) {
      setOnboardingRoute("import-wallet");
      return;
    }
    const check = evaluateVaultPassword(password);
    if (!check.valid) return setErrorMsg(check.error ?? "Weak password.");
    if (password !== confirmPassword)
      return setErrorMsg("Passwords do not match.");

    const secretInput = pendingImportSecret;
    void runAction(async () => {
      const imported = await sendPopupMessage<{ publicKey: string | null }>({
        type: "IMPORT_WALLET",
        input: secretInput,
        password,
      });
      if (imported.publicKey) {
        await sendPopupMessage({
          type: "API_REGISTER",
          body: { wallet: imported.publicKey },
        }).catch(() => undefined);
      }
      setPassword("");
      setConfirmPassword("");
      setPendingImportSecret(null);
      setAppRoute("dashboard");
      await refreshAll();
    }, "Unable to import wallet. Check your recovery phrase or private key.");
  };

  const handleUnlockVault = (event: React.FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await sendPopupMessage({
        type: "UNLOCK_WALLET",
        password: unlockPassword,
      });
      setUnlockPassword("");
      setAppRoute("dashboard");
      await refreshAll();
    }, "Unable to unlock vault.");
  };

  const handleLock = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setRevealedSecret(null);
    setCreatedMnemonic(null);
    setExportKind(null);
    setExportPassword("");
    setAppRoute("dashboard");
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
      setPassword("");
      setConfirmPassword("");
      setPendingImportSecret(null);
      setRevealedSecret(null);
      setCreatedMnemonic(null);
      setStats(null);
      setBalances(null);
      setAppRoute("dashboard");
      setOnboardingRoute("onboarding");
      await refreshAll();
    }, "Unable to reset vault");
  };

  const handleToggleHud = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setHudBusy(true);
    void (async () => {
      try {
        const tab = (await resolveCurrentTerminalTab()) ?? activeTab;
        if (!tab) {
          setNoticeMsg(
            uiSettings.language === "RU"
              ? "Откройте терминал (Axiom, GMGN, Photon, BullX, Pump.fun) для запуска HUD."
              : "Open a supported terminal (Axiom, GMGN, Photon, BullX, Pump.fun) to launch HUD.",
          );
          return;
        }
        const open = Boolean(
          status.hudActive && status.activeHudTabId === tab.id,
        );
        if (!open) {
          await chrome.storage?.local
            ?.set({ velti_hud_dismissed_v1: false })
            .catch(() => {});
          const lay = await loadHudLayout();
          await saveHudLayout({
            ...lay,
            minimized: false,
            resetNonce: Date.now(),
          });
        }
        const res = await sendPopupMessage<{
          hudActive: boolean;
          activeHudTabId: number | null;
        }>({
          type: "SET_HUD_ACTIVE",
          active: !open,
          tabId: tab.id,
        });
        setStatus((prev) => ({
          ...prev,
          hudActive: res?.hudActive ?? !open,
          activeHudTabId: res?.activeHudTabId ?? (!open ? tab.id : null),
        }));
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to update HUD",
        );
      } finally {
        setHudBusy(false);
      }
    })();
  };

  const handleBuildTransfer = () => {
    if (!status.publicKey) return;
    if (paperState?.enabled) {
      return setErrorMsg(
        "Withdrawals are disabled in Paper Trading mode. Switch to Live Mode first.",
      );
    }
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
    if (paperState?.enabled) {
      setPendingBuild(null);
      return setErrorMsg(
        "Withdrawals are disabled in Paper Trading mode. Switch to Live Mode first.",
      );
    }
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
        `Transfer ${shorten(res.txSignature, 5, 5)} ${res.confirmed ? "confirmed" : "submitted"}.`,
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
      if (paperState?.enabled) {
        const paperRes = await sendPopupMessage<PaperTradeResult>({
          type: "PAPER_TRADE",
          mint,
          side: "sell",
          platform,
          sellPct: 100,
          slippageBps: preferences?.slippageBps ?? 1500,
          priorityFeeLamports: preferences?.priorityFeeLamports ?? 0,
          jitoTipLamports: preferences?.jitoTipLamports ?? 0,
        });
        if (activeAlert?.mint === mint) setActiveAlert(null);
        setNoticeMsg(
          `Paper Emergency Exit 100% executed (${shorten(paperRes.signature, 6, 4)})`,
        );
        await refreshAll();
        return;
      }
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
        `Emergency Exit 100% signed (${shorten(signed.signature, 5, 4)})`,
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
      setNoticeMsg("Settings saved.");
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

  const handleSavePaperConfig = (patch: {
    readonly enabled: boolean;
    readonly startingSol?: number;
    readonly reset?: boolean;
  }) => {
    void runAction(async () => {
      const next = await sendPopupMessage<PaperStateSnapshot>({
        type: "SET_PAPER_CONFIG",
        ...patch,
      });
      setPaperState(next);
      if (status.unlocked && status.publicKey) {
        const [balRes, statsRes] = await Promise.all([
          sendPopupMessage<ChainBalancesResponse>({
            type: "API_BALANCES",
            wallet: status.publicKey,
          }).catch(() => undefined),
          sendPopupMessage<UserStatsResponse>({
            type: "API_STATS",
            wallet: status.publicKey,
          }).catch(() => undefined),
        ]);
        if (balRes && Array.isArray(balRes.balances)) setBalances(balRes);
        if (statsRes) setStats(statsRes);
      }
    }, "Unable to update paper trading settings");
  };

  const handleClearHistory = (mode?: "paper" | "live") => {
    void runAction(async () => {
      const next = await sendPopupMessage<readonly TradeHistoryEntry[]>({
        type: "CLEAR_TRADE_HISTORY",
        ...(mode ? { mode } : {}),
      });
      if (Array.isArray(next)) setTradeHistory(next);
    }, "Unable to clear trade history");
  };

  const handleResetHudPosition = () => {
    try {
      localStorage.removeItem("ag_p");
      localStorage.removeItem("ag_c");
    } catch {
      /* ignore */
    }
    void saveHudLayout({
      ...DEFAULT_HUD_LAYOUT,
      resetNonce: Date.now(),
    });
    setNoticeMsg("HUD dock position reset.");
  };

  const isUnlocked =
    status.exists && status.unlocked && Boolean(status.publicKey);
  const hudOpen = Boolean(
    activeTab && status.hudActive && status.activeHudTabId === activeTab.id,
  );

  if (!status.exists) {
    if (onboardingRoute === "create-password") {
      return (
        <CreatePasswordScreen
          stepLabel="Step 1 of 2"
          progressPct={50}
          password={password}
          confirmPassword={confirmPassword}
          busy={busy}
          errorMsg={errorMsg}
          ctaLabel="Continue"
          onBack={() => {
            setErrorMsg(null);
            setOnboardingRoute("onboarding");
          }}
          onChangePassword={(v) => {
            setErrorMsg(null);
            setPassword(v);
          }}
          onChangeConfirmPassword={(v) => {
            setErrorMsg(null);
            setConfirmPassword(v);
          }}
          onSubmit={handleCreateVault}
        />
      );
    }

    if (onboardingRoute === "import-wallet") {
      return (
        <ImportWalletScreen
          busy={busy}
          errorMsg={errorMsg}
          onBack={() => {
            setErrorMsg(null);
            setOnboardingRoute("onboarding");
          }}
          onContinue={(secretInput) => {
            setErrorMsg(null);
            setPendingImportSecret(secretInput);
            setOnboardingRoute("import-password");
          }}
        />
      );
    }

    if (onboardingRoute === "import-password") {
      return (
        <CreatePasswordScreen
          stepLabel="Step 2 of 2"
          progressPct={100}
          password={password}
          confirmPassword={confirmPassword}
          busy={busy}
          errorMsg={errorMsg}
          ctaLabel="Open Velti Vault"
          onBack={() => {
            setErrorMsg(null);
            setOnboardingRoute("import-wallet");
          }}
          onChangePassword={(v) => {
            setErrorMsg(null);
            setPassword(v);
          }}
          onChangeConfirmPassword={(v) => {
            setErrorMsg(null);
            setConfirmPassword(v);
          }}
          onSubmit={handleImportWithPassword}
        />
      );
    }

    return (
      <OnboardingScreen
        onCreateWallet={() => {
          setErrorMsg(null);
          setOnboardingRoute("create-password");
        }}
        onImportWallet={() => {
          setErrorMsg(null);
          onImportWallet?.();
          setOnboardingRoute("import-wallet");
        }}
      />
    );
  }

  if (!isUnlocked) {
    return (
      <UnlockVaultScreen
        unlockPassword={unlockPassword}
        busy={busy}
        errorMsg={errorMsg}
        onChangeUnlockPassword={(v) => {
          setErrorMsg(null);
          setUnlockPassword(v);
        }}
        onUnlockVault={handleUnlockVault}
        onResetVault={handleResetVault}
      />
    );
  }

  if (createdMnemonic) {
    return (
      <RecoveryPhraseScreen
        mnemonic={createdMnemonic}
        copied={copiedTarget === "mnemonic"}
        onCopy={() => copyValue(createdMnemonic, "mnemonic")}
        onConfirmSaved={() => setCreatedMnemonic(null)}
      />
    );
  }

  const renderScreen = () => {
    if (appRoute === "fee-tier") {
      return (
        <FeeTierScreen
          stats={stats}
          language={uiSettings.language}
          paperEnabled={Boolean(paperState?.enabled)}
          onSwitchToLive={() => handleSavePaperConfig({ enabled: false })}
          onBack={goBackToDashboard}
        />
      );
    }

    if (appRoute === "history") {
      return (
        <HistoryScreen
          trades={tradeHistory}
          paperEnabled={Boolean(paperState?.enabled)}
          soundEffects={uiSettings.soundEffects}
          language={uiSettings.language}
          onBack={goBackToDashboard}
          onClearHistory={handleClearHistory}
        />
      );
    }

    if (appRoute === "asset-detail" && selectedAssetDetail) {
      return (
        <AssetDetailScreen
          asset={selectedAssetDetail}
          language={uiSettings.language}
          onBack={goBackToDashboard}
          onSend={(assetId) => {
            setSendAsset(assetId);
            setAppRoute("withdraw");
          }}
          onReceive={() => setAppRoute("deposit")}
        />
      );
    }

    if (appRoute === "deposit") {
      return (
        <DepositScreen
          walletAddress={status.publicKey!}
          copied={copiedTarget === "deposit"}
          soundEffects={uiSettings.soundEffects}
          language={uiSettings.language}
          onBack={goBackToDashboard}
          onCopy={() => copyValue(status.publicKey!, "deposit")}
        />
      );
    }

    if (appRoute === "withdraw") {
      return (
        <WithdrawScreen
          balances={balances?.balances ?? []}
          selectedAsset={sendAsset}
          recipient={sendRecipient}
          amount={sendAmount}
          pendingBuild={pendingBuild}
          lastTxUrl={lastTxUrl}
          busy={busy}
          paperEnabled={Boolean(paperState?.enabled)}
          soundEffects={uiSettings.soundEffects}
          language={uiSettings.language}
          errorMsg={errorMsg}
          noticeMsg={noticeMsg}
          onBack={goBackToDashboard}
          onSwitchToLive={() =>
            handleSavePaperConfig({
              enabled: false,
              startingSol: paperState?.startingSol,
            })
          }
          onChangeAsset={setSendAsset}
          onChangeRecipient={(v) => {
            setErrorMsg(null);
            setSendRecipient(v);
          }}
          onChangeAmount={(v) => {
            setErrorMsg(null);
            setSendAmount(v);
          }}
          onBuildTransfer={handleBuildTransfer}
          onConfirmTransfer={handleConfirmTransfer}
          onCancelPending={clearPending}
        />
      );
    }

    if (appRoute === "settings") {
      return (
        <SettingsScreen
          status={status}
          preferences={preferences}
          uiSettings={uiSettings}
          hudSettings={hudSettings}
          paperState={paperState}
          busy={busy}
          exportKind={exportKind}
          exportPassword={exportPassword}
          revealedSecret={revealedSecret}
          copiedSecret={copiedTarget === "secret"}
          errorMsg={errorMsg}
          noticeMsg={noticeMsg}
          activeTab={activeTab}
          hudOpen={hudOpen}
          hudBusy={hudBusy}
          onBack={goBackToDashboard}
          onSavePrefs={handleSavePrefs}
          onUpdateUiSettings={handleUpdateUiSettings}
          onUpdateHudSettings={(patch) => {
            handleUpdateHudSettings(patch);
            if (patch.slippagePct !== undefined) {
              handleSavePrefs({
                slippageBps: slippagePctToBps(patch.slippagePct),
              });
            }
          }}
          onResetHudPosition={handleResetHudPosition}
          onSavePaperConfig={handleSavePaperConfig}
          onToggleHud={handleToggleHud}
          onChangeExportKind={setExportKind}
          onChangeExportPassword={setExportPassword}
          onExportSecret={handleExportSecret}
          onCopySecret={(val) => copyValue(val, "secret")}
          onHideSecret={() => {
            setRevealedSecret(null);
            setExportPassword("");
          }}
        />
      );
    }

    return (
      <DashboardScreen
        publicKey={status.publicKey!}
        balances={balances}
        stats={stats}
        copiedAddress={copiedTarget === "address"}
        currencyMode={currencyMode}
        odometerTempo={uiSettings.odometerTempo}
        soundEffects={uiSettings.soundEffects}
        language={uiSettings.language}
        errorMsg={errorMsg}
        noticeMsg={noticeMsg}
        activeTabLabel={activeTab?.label ?? null}
        hudOpen={hudOpen}
        hudBusy={hudBusy}
        onToggleHud={handleToggleHud}
        onToggleCurrency={() =>
          setCurrencyMode((c) => (c === "USD" ? "SOL" : "USD"))
        }
        onCopyAddress={() => copyValue(status.publicKey!, "address")}
        onLock={handleLock}
        onOpenSettings={() => {
          setErrorMsg(null);
          setNoticeMsg(null);
          setAppRoute("settings");
        }}
        onOpenDeposit={() => {
          setErrorMsg(null);
          setNoticeMsg(null);
          setAppRoute("deposit");
        }}
        onOpenWithdraw={(assetId) => {
          setErrorMsg(null);
          setNoticeMsg(null);
          if (assetId) setSendAsset(assetId);
          setAppRoute("withdraw");
        }}
        onOpenHistory={() => {
          setErrorMsg(null);
          setNoticeMsg(null);
          setAppRoute("history");
        }}
        onOpenFeeTier={() => {
          setErrorMsg(null);
          setNoticeMsg(null);
          setAppRoute("fee-tier");
        }}
        onSelectAsset={(asset) => {
          setSelectedAssetDetail(asset);
          setErrorMsg(null);
          setNoticeMsg(null);
          setAppRoute("asset-detail");
        }}
      />
    );
  };

  return (
    <div
      className={activeAlert ? "v-frame v-frame-alert" : "v-frame"}
      style={{ position: "relative" }}
    >
      {activeAlert ? (
        <div
          style={{
            position: "absolute",
            top: 52,
            left: 16,
            right: 16,
            zIndex: 30,
          }}
        >
          <GuardAlertBanner
            alert={activeAlert}
            busy={busy}
            onOpenGuard={() => setAppRoute("dashboard")}
            onEmergencyExit={() =>
              handleEmergencyExit(activeAlert.mint, activeAlert.platform)
            }
            onDismiss={() => setActiveAlert(null)}
          />
        </div>
      ) : null}
      {renderScreen()}
    </div>
  );
}
