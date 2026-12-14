import type React from "react";
import { useEffect, useRef, useState } from "react";
import type {
  ChainBalancesResponse,
  TokenAnalysisResponse,
  UserStatsResponse,
} from "../../../shared-contracts/api-types";
import { createHudView, type HudModel } from "../content/hudView";
import type { BalanceCurrencyMode } from "../popup/components/OdometerBalance";
import { OnboardingScreen } from "../popup/components/onboarding/OnboardingScreen";
import { AssetDetailScreen } from "../popup/components/screens/AssetDetailScreen";
import { CreatePasswordScreen } from "../popup/components/screens/CreatePasswordScreen";
import {
  type DashboardAssetItem,
  DashboardScreen,
} from "../popup/components/screens/DashboardScreen";
import { DepositScreen } from "../popup/components/screens/DepositScreen";
import { FeeTierScreen } from "../popup/components/screens/FeeTierScreen";
import { ImportWalletScreen } from "../popup/components/screens/ImportWalletScreen";
import { RecoveryPhraseScreen } from "../popup/components/screens/RecoveryPhraseScreen";
import { SettingsScreen } from "../popup/components/screens/SettingsScreen";
import { UnlockVaultScreen } from "../popup/components/screens/UnlockVaultScreen";
import { WithdrawScreen } from "../popup/components/screens/WithdrawScreen";
import type { ExportKind } from "../popup/components/VaultSettings";
import {
  DEFAULT_VELTI_UI_SETTINGS,
  type VeltiUiSettings,
} from "../popup/utils/veltiSettings";
import {
  DEFAULT_HUD_LAYOUT,
  DEFAULT_HUD_SETTINGS,
  type HudTradeSettings,
} from "../shared/hudConfig";

const DEMO_WALLET_VALID = "7xKpG8YtW9b4kL2mN8qR5vP9mQz7xKpG8YtW9b4k9mQz";
const DEMO_MNEMONIC =
  "velvet anchor timber pulse orbit signal cipher matrix quartz drift ember vault";

const DEMO_BALANCES: ChainBalancesResponse = {
  chain: "solana",
  wallet: DEMO_WALLET_VALID,
  nativeSymbol: "SOL",
  totalUsd: 2845.2,
  updatedAt: "2026-12-14T08:00:00.000Z",
  balances: [
    {
      address: null,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      rawBalance: "14820000000",
      uiBalance: "14.82",
      priceUsd: 150.0,
      valueUsd: 2223.0,
      isNative: true,
      isStablecoin: false,
    },
    {
      address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      symbol: "USDC",
      name: "USDC",
      decimals: 6,
      rawBalance: "422200000",
      uiBalance: "422.20",
      priceUsd: 1.0,
      valueUsd: 422.2,
      isNative: false,
      isStablecoin: true,
    },
    {
      address: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
      symbol: "USDT",
      name: "USDT",
      decimals: 6,
      rawBalance: "200000000",
      uiBalance: "200.00",
      priceUsd: 1.0,
      valueUsd: 200.0,
      isNative: false,
      isStablecoin: true,
    },
  ],
  mode: "live",
};

const DEMO_SOL_ASSET: DashboardAssetItem = {
  id: "native",
  symbol: "SOL",
  name: "Solana",
  isNative: true,
  uiBalance: "14.82",
  numericBalance: 14.82,
  priceUsd: 150.0,
  valueUsd: 2223.0,
  change24hPct: 4.2,
  verified: true,
};

const DEMO_STATS: UserStatsResponse = {
  wallet: DEMO_WALLET_VALID,
  referralCode: "VELTI73",
  referredBy: null,
  referralBoundAt: null,
  currentReferralSharePct: 35,
  referralDaysRemainingAt35: 90,
  cumulativeVolumeUsd: 42500,
  currentTier: {
    code: "TRADER_45",
    bps: 45,
    minVolumeUsd: 15_000,
    label: "Active Trader (0.45%)",
  },
  nextTier: {
    code: "WHALE_30",
    bps: 30,
    minVolumeUsd: 100_000,
    label: "Whale (0.30%)",
  },
  volumeToNextTierUsd: 57_500,
  totalFeesPaidUsd: 191.25,
  totalSavedUsd: 203.75,
  referralEarningsUsd: 0,
  activeReferralsCount: 0,
  tradesCount: 38,
};

const DEMO_ANALYSIS: TokenAnalysisResponse = {
  mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  symbol: "WIF",
  name: "dogwifhat",
  creatorWallet: DEMO_WALLET_VALID,
  creationSlot: 298120312,
  analyzedSlots: [298120312, 298120314],
  bundleSharePct: 4.2,
  bundledWalletsCount: 4,
  clusters: [],
  watchWallets: [],
  riskLevel: "LOW",
  liquidityUsd: 41_200_000,
  marketCapUsd: 2_840_000_000,
  priceUsd: 2.841,
  cached: false,
  analyzedAt: new Date().toISOString(),
  mode: "live",
};

type PreviewScreenId =
  | "01"
  | "01A"
  | "01B"
  | "01C"
  | "02"
  | "03"
  | "03a"
  | "03b"
  | "04"
  | "05"
  | "06"
  | "dock";

const SCREEN_TABS: readonly {
  readonly id: PreviewScreenId;
  readonly label: string;
}[] = [
  { id: "01", label: "01 · Onboarding" },
  { id: "01A", label: "01A · Password" },
  { id: "01B", label: "01B · Recovery" },
  { id: "01C", label: "01C · Import" },
  { id: "02", label: "02 · Unlock" },
  { id: "03", label: "03 · Dashboard" },
  { id: "03a", label: "03a · Fee Tier" },
  { id: "03b", label: "03b · Asset Detail" },
  { id: "04", label: "04 · Deposit" },
  { id: "05", label: "05 · Withdraw" },
  { id: "06", label: "06 · Settings" },
  { id: "dock", label: "Floating Dock" },
];

const WIDTH_PRESETS = [360, 400, 480] as const;

function FloatingDockPreview(): React.ReactElement {
  const expandedHostRef = useRef<HTMLDivElement | null>(null);
  const collapsedHostRef = useRef<HTMLDivElement | null>(null);
  const [buySol, setBuySol] = useState(1);
  const [antiRug, setAntiRug] = useState(true);
  const [trailing, setTrailing] = useState(false);
  const [hudCfg, setHudCfg] = useState<HudTradeSettings>(DEFAULT_HUD_SETTINGS);

  useEffect(() => {
    const mount = (
      hostEl: HTMLDivElement | null,
      collapsed: boolean,
    ): (() => void) => {
      if (!hostEl) return () => {};
      const wrapper = document.createElement("div");
      hostEl.innerHTML = "";
      hostEl.appendChild(wrapper);
      const shadow = wrapper.attachShadow({ mode: "open" });

      const view = createHudView(shadow, {
        col: () => {},
        cls: () => {},
        cp: () => {},
        rf: () => {},
        trd: (side, v) => {
          if (side === "buy") setBuySol(v);
        },
        ar: () => setAntiRug((v) => !v),
        tr: () => setTrailing((v) => !v),
        lv: () => {},
        sim: () => {},
        dto: () => {},
        saveCfg: (next) => setHudCfg(next),
      });

      const model: HudModel = {
        pl: "axiom",
        lb: "Axiom",
        m: DEMO_ANALYSIS.mint,
        col: collapsed,
        vis: true,
        hr: false,
        an: DEMO_ANALYSIS,
        ld: false,
        ae: null,
        re: null,
        ws: {
          exists: true,
          unlocked: true,
          publicKey: DEMO_WALLET_VALID,
          wsConnected: true,
        },
        st: DEMO_STATS,
        ar: antiRug,
        tr: trailing,
        sl: 15,
        tp: 50,
        slU: 2.41,
        ep: 2.84,
        tk: {
          type: "PRICE_TICK",
          wallet: DEMO_WALLET_VALID,
          mint: DEMO_ANALYSIS.mint,
          priceUsd: 2.48,
          peakPriceUsd: 2.95,
          pnlPct: 4.2,
          devHoldingPct: 1.9,
          marketCapUsd: 2_840_000_000,
          timestamp: new Date().toISOString(),
        },
        bs: buySol,
        pos: {
          sol: 14.82,
          token: 180.0,
          tokenUsd: 446.76,
        },
        ex: null,
        to: null,
        by: null,
        md: "live",
        cfg: hudCfg,
        lay: { ...DEFAULT_HUD_LAYOUT, minimized: collapsed },
      };
      view.render(model);
      const wrapEl = shadow.querySelector<HTMLElement>(".w");
      if (wrapEl) {
        wrapEl.style.position = "relative";
        wrapEl.style.transform = "none";
      }
      return () => {
        view.destroy();
        wrapper.remove();
      };
    };

    const unsub1 = mount(expandedHostRef.current, false);
    const unsub2 = mount(collapsedHostRef.current, true);
    return () => {
      unsub1();
      unsub2();
    };
  }, [buySol, antiRug, trailing, hudCfg]);

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 32,
        alignItems: "flex-start",
        justifyContent: "center",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: "#9CA3AF",
            letterSpacing: "0.08em",
            textAlign: "center",
          }}
        >
          {"VELTI OVERLAY // DOCKED"}
        </div>
        <div ref={expandedHostRef} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: "#9CA3AF",
            letterSpacing: "0.08em",
            textAlign: "center",
          }}
        >
          FLOATING HUD (COLLAPSED)
        </div>
        <div ref={collapsedHostRef} />
      </div>
    </div>
  );
}

export function PreviewApp(): React.ReactElement {
  const initialTab = ((): PreviewScreenId => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get("screen") as PreviewScreenId | null;
    return s && SCREEN_TABS.some((t) => t.id === s) ? s : "03";
  })();

  const initialWidth = ((): number => {
    const params = new URLSearchParams(window.location.search);
    const w = Number(params.get("width"));
    return w === 360 || w === 400 || w === 480 ? w : 400;
  })();

  const [active, setActive] = useState<PreviewScreenId>(initialTab);
  const [panelWidth, setPanelWidth] = useState<number>(initialWidth);
  const [password, setPassword] = useState("Velti_Vault99!");
  const [confirmPassword, setConfirmPassword] = useState("Velti_Vault99!");
  const [unlockPassword, setUnlockPassword] = useState("Velti_Vault99!");
  const [copied, setCopied] = useState(false);
  const [currencyMode, setCurrencyMode] = useState<BalanceCurrencyMode>("USD");
  const [uiSettings, setUiSettings] = useState<VeltiUiSettings>(
    DEFAULT_VELTI_UI_SETTINGS,
  );
  const [autoLock, setAutoLock] = useState(15);
  const [slippageBps, setSlippageBps] = useState(250);
  const [selectedAsset, setSelectedAsset] = useState("native");
  const [detailAsset, setDetailAsset] =
    useState<DashboardAssetItem>(DEMO_SOL_ASSET);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("7.41");
  const [exportKind, setExportKind] = useState<ExportKind>(null);
  const [exportPassword, setExportPassword] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.add("ag-preview-page");
    return () => document.documentElement.classList.remove("ag-preview-page");
  }, []);

  const flashCopy = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const renderScreen = (id: Exclude<PreviewScreenId, "dock">) => {
    switch (id) {
      case "01":
        return (
          <OnboardingScreen
            onCreateWallet={() => setActive("01A")}
            onImportWallet={() => setActive("01C")}
          />
        );
      case "01A":
        return (
          <CreatePasswordScreen
            password={password}
            confirmPassword={confirmPassword}
            busy={false}
            errorMsg={null}
            onBack={() => setActive("01")}
            onChangePassword={setPassword}
            onChangeConfirmPassword={setConfirmPassword}
            onSubmit={(e) => {
              e.preventDefault();
              setActive("01B");
            }}
          />
        );
      case "01B":
        return (
          <RecoveryPhraseScreen
            mnemonic={DEMO_MNEMONIC}
            copied={copied}
            onBack={() => setActive("01A")}
            onCopy={flashCopy}
            onConfirmSaved={() => setActive("03")}
          />
        );
      case "01C":
        return (
          <ImportWalletScreen
            busy={false}
            errorMsg={null}
            onBack={() => setActive("01")}
            onContinue={() => setActive("03")}
          />
        );
      case "02":
        return (
          <UnlockVaultScreen
            unlockPassword={unlockPassword}
            busy={false}
            errorMsg={null}
            onChangeUnlockPassword={setUnlockPassword}
            onUnlockVault={(e) => {
              e.preventDefault();
              setActive("03");
            }}
            onResetVault={() => setActive("01")}
          />
        );
      case "03":
        return (
          <DashboardScreen
            publicKey={DEMO_WALLET_VALID}
            balances={DEMO_BALANCES}
            stats={DEMO_STATS}
            copiedAddress={copied}
            currencyMode={currencyMode}
            odometerTempo={uiSettings.odometerTempo}
            soundEffects={uiSettings.soundEffects}
            language={uiSettings.language}
            errorMsg={null}
            noticeMsg={notice}
            onToggleCurrency={() =>
              setCurrencyMode((c) => (c === "USD" ? "SOL" : "USD"))
            }
            onCopyAddress={flashCopy}
            onLock={() => setActive("02")}
            onOpenSettings={() => setActive("06")}
            onOpenDeposit={() => setActive("04")}
            onOpenWithdraw={(assetId) => {
              if (assetId) setSelectedAsset(assetId);
              setActive("05");
            }}
            onOpenFeeTier={() => setActive("03a")}
            onSelectAsset={(asset) => {
              setDetailAsset(asset);
              setActive("03b");
            }}
          />
        );
      case "03a":
        return (
          <FeeTierScreen
            stats={DEMO_STATS}
            language={uiSettings.language}
            onBack={() => setActive("03")}
          />
        );
      case "03b":
        return (
          <AssetDetailScreen
            asset={detailAsset}
            language={uiSettings.language}
            onBack={() => setActive("03")}
            onSend={(assetId) => {
              setSelectedAsset(assetId);
              setActive("05");
            }}
            onReceive={() => setActive("04")}
          />
        );
      case "04":
        return (
          <DepositScreen
            walletAddress={DEMO_WALLET_VALID}
            copied={copied}
            soundEffects={uiSettings.soundEffects}
            language={uiSettings.language}
            onBack={() => setActive("03")}
            onCopy={flashCopy}
          />
        );
      case "05":
        return (
          <WithdrawScreen
            balances={DEMO_BALANCES.balances}
            selectedAsset={selectedAsset}
            recipient={recipient}
            amount={amount}
            pendingBuild={null}
            lastTxUrl={null}
            busy={false}
            soundEffects={uiSettings.soundEffects}
            language={uiSettings.language}
            errorMsg={null}
            noticeMsg={null}
            onBack={() => setActive("03")}
            onChangeAsset={setSelectedAsset}
            onChangeRecipient={setRecipient}
            onChangeAmount={setAmount}
            onBuildTransfer={() => {}}
            onConfirmTransfer={() => {}}
            onCancelPending={() => {}}
          />
        );
      case "06":
        return (
          <SettingsScreen
            status={{
              exists: true,
              unlocked: true,
              publicKey: DEMO_WALLET_VALID,
              wsConnected: true,
              autoLockState: "armed",
              autoLockMinutes: autoLock,
              activeGuardCount: 1,
              unlockedAt: Date.now(),
            }}
            preferences={{
              autoLockMinutes: autoLock,
              slippageBps,
              priorityFeeLamports: 0,
              jitoTipLamports: 0,
            }}
            uiSettings={uiSettings}
            busy={false}
            exportKind={exportKind}
            exportPassword={exportPassword}
            revealedSecret={revealedSecret}
            copiedSecret={copied}
            errorMsg={null}
            noticeMsg={notice}
            activeTab={null}
            hudOpen={false}
            hudBusy={false}
            onBack={() => setActive("03")}
            onSavePrefs={(patch) => {
              if (patch.autoLockMinutes !== undefined)
                setAutoLock(patch.autoLockMinutes);
              if (patch.slippageBps !== undefined)
                setSlippageBps(patch.slippageBps);
            }}
            onUpdateUiSettings={(patch) =>
              setUiSettings((prev) => ({ ...prev, ...patch }))
            }
            onResetHudPosition={() => setNotice("HUD dock position reset.")}
            onToggleHud={() => {}}
            onChangeExportKind={setExportKind}
            onChangeExportPassword={setExportPassword}
            onExportSecret={(e) => {
              e.preventDefault();
              setRevealedSecret(
                exportKind === "mnemonic"
                  ? DEMO_MNEMONIC
                  : "5MaiiCavjCmn9Hs1o3eznqDEhRwxo7pXiAYez7keQUviUkauRiTMD8DrESdrNjN8zd9mTmVhRvBJeg5vhyvgrAhG",
              );
            }}
            onCopySecret={flashCopy}
            onHideSecret={() => {
              setRevealedSecret(null);
              setExportPassword("");
            }}
          />
        );
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#000000",
        color: "#F4F4F6",
        padding: "20px 24px 40px",
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: 1280,
          margin: "0 auto 24px",
          paddingBottom: 14,
          borderBottom: "1px solid #1C1E26",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div
              style={{
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: "-0.02em",
                color: "#FFFFFF",
              }}
            >
              Velti — Chrome MV3 Side Panel Preview
            </div>
            <div style={{ fontSize: 12, color: "#9CA3AF", marginTop: 2 }}>
              Side Panel-First (360–480px+) · Pure Inter · Single Orange · Zero
              Green / Zero Purple
            </div>
          </div>

          {/* Width switcher for Side Panel responsiveness testing */}
          <fieldset className="v-seg" aria-label="Side Panel width">
            {WIDTH_PRESETS.map((w) => (
              <button
                key={w}
                type="button"
                className={
                  panelWidth === w ? "v-seg-btn v-seg-btn-active" : "v-seg-btn"
                }
                onClick={() => setPanelWidth(w)}
              >
                {w}px
              </button>
            ))}
          </fieldset>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {SCREEN_TABS.map((tab) => {
            const isActive = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActive(tab.id)}
                style={{
                  padding: "6px 11px",
                  borderRadius: 6,
                  border: `1px solid ${isActive ? "#FF4D00" : "#24262E"}`,
                  backgroundColor: isActive ? "#17181E" : "#111216",
                  color: isActive ? "#FFFFFF" : "#9CA3AF",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {active === "dock" ? (
        <FloatingDockPreview />
      ) : (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <div
            data-testid="velti-sidepanel-viewport"
            style={{
              width: panelWidth,
              height: 680,
              border: "1px solid #24262E",
              borderRadius: 10,
              overflow: "hidden",
              backgroundColor: "#0A0A0A",
            }}
          >
            {renderScreen(active)}
          </div>
        </div>
      )}
    </div>
  );
}
