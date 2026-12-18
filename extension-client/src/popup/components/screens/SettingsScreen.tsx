import type React from "react";
import { useState } from "react";
import {
  PLATFORM_LABELS,
  TRADING_PLATFORMS,
  type TradingPlatform,
} from "../../../../../shared-contracts/api-types";
import {
  DEFAULT_HUD_SETTINGS,
  type HudTradeSettings,
} from "../../../shared/hudConfig";
import type {
  PaperStateSnapshot,
  WalletStatusData,
} from "../../../shared/hudProtocol";
import type { WalletPreferences } from "../../../shared/popupProtocol";
import { playMechanicalClick, unlockVeltiAudio } from "../../utils/soundEngine";
import type {
  OdometerTempo,
  VeltiLanguage,
  VeltiUiSettings,
} from "../../utils/veltiSettings";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
} from "../Icons";
import type { ExportKind } from "../VaultSettings";

export interface SettingsScreenProps {
  readonly status: WalletStatusData;
  readonly preferences: WalletPreferences | null;
  readonly uiSettings: VeltiUiSettings;
  readonly hudSettings?: HudTradeSettings;
  readonly paperState?: PaperStateSnapshot | null;
  readonly busy: boolean;
  readonly exportKind: ExportKind;
  readonly exportPassword: string;
  readonly revealedSecret: string | null;
  readonly copiedSecret: boolean;
  readonly errorMsg: string | null;
  readonly noticeMsg: string | null;
  readonly activeTab: {
    readonly id: number;
    readonly platform: TradingPlatform;
    readonly label: string;
  } | null;
  readonly hudOpen: boolean;
  readonly hudBusy: boolean;
  readonly onBack: () => void;
  readonly onSavePrefs: (patch: Partial<WalletPreferences>) => void;
  readonly onUpdateUiSettings: (patch: Partial<VeltiUiSettings>) => void;
  readonly onUpdateHudSettings?: (patch: Partial<HudTradeSettings>) => void;
  readonly onSavePaperConfig?: (patch: {
    readonly enabled: boolean;
    readonly startingSol?: number;
    readonly reset?: boolean;
  }) => void;
  readonly onResetHudPosition: () => void;
  readonly onToggleHud: () => void;
  readonly onChangeExportKind: (kind: ExportKind) => void;
  readonly onChangeExportPassword: (val: string) => void;
  readonly onExportSecret: (event: React.FormEvent) => void;
  readonly onCopySecret: (secret: string) => void;
  readonly onHideSecret: () => void;
}

const TEMPO_OPTIONS: readonly {
  readonly id: OdometerTempo;
  readonly label: string;
}[] = [
  { id: "fast", label: "Fast" },
  { id: "bam-bam", label: "Bam-bam" },
  { id: "cinema", label: "Cinema" },
];

const AUTO_LOCK_OPTIONS = [5, 15, 30] as const;
const LANG_OPTIONS: readonly VeltiLanguage[] = ["EN", "RU"];
const PAPER_SOL_PRESETS = [1, 5, 10, 50] as const;

export function SettingsScreen({
  status,
  preferences,
  uiSettings,
  hudSettings = DEFAULT_HUD_SETTINGS,
  paperState = null,
  busy,
  exportKind,
  exportPassword,
  revealedSecret,
  copiedSecret,
  errorMsg,
  noticeMsg,
  activeTab,
  hudOpen,
  hudBusy,
  onBack,
  onSavePrefs,
  onUpdateUiSettings,
  onUpdateHudSettings,
  onSavePaperConfig,
  onResetHudPosition,
  onToggleHud,
  onChangeExportKind,
  onChangeExportPassword,
  onExportSecret,
  onCopySecret,
  onHideSecret,
}: SettingsScreenProps): React.ReactElement {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [terminalsOpen, setTerminalsOpen] = useState(false);
  const [showExportPw, setShowExportPw] = useState(false);

  const isRu = uiSettings.language === "RU";
  const paperEnabled = Boolean(paperState?.enabled);
  const paperStartingSol = paperState?.startingSol ?? 10;
  const paperBalanceSol = paperState?.solBalance ?? paperStartingSol;
  const isCustomPaperStart = !PAPER_SOL_PRESETS.includes(
    paperStartingSol as 1 | 5 | 10 | 50,
  );

  const handlePaperCustomBalance = (raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num) || num < 0.01 || num > 100_000) return;
    onSavePaperConfig?.({
      enabled: paperEnabled,
      startingSol: num,
      reset: true,
    });
  };
  const autoLockMinutes =
    preferences?.autoLockMinutes ?? status.autoLockMinutes ?? 15;
  const slippagePct = hudSettings.slippagePct;
  const primaryPreset = hudSettings.buyPresets[2] ?? 1;

  const enabledTerminalCount = TRADING_PLATFORMS.filter(
    (p) => uiSettings.enabledTerminals[p] !== false,
  ).length;

  const clickSound = () => {
    unlockVeltiAudio();
    playMechanicalClick(uiSettings.soundEffects, "key");
  };

  const handleToggleTerminal = (platform: TradingPlatform) => {
    clickSound();
    onUpdateUiSettings({
      enabledTerminals: {
        ...uiSettings.enabledTerminals,
        [platform]: !uiSettings.enabledTerminals[platform],
      },
    });
  };

  const handleChangeBuyPreset = (idx: 0 | 1 | 2 | 3, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num) || num < 0.0001 || num > 1000) return;
    const next: [number, number, number, number] = [...hudSettings.buyPresets];
    next[idx] = num;
    onUpdateHudSettings?.({ buyPresets: next });
  };

  const handleChangeSellPreset = (idx: 0 | 1 | 2 | 3, raw: string) => {
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num) || num < 1 || num > 100) return;
    const next: [number, number, number, number] = [...hudSettings.sellPresets];
    next[idx] = num;
    onUpdateHudSettings?.({ sellPresets: next });
  };

  return (
    <div className="v-frame v-anim-forward" data-screen="settings">
      <div className="v-shell">
        <header className="v-topbar">
          <div className="v-topbar-left">
            <button
              type="button"
              className="v-back-btn"
              onClick={onBack}
              aria-label="Back to dashboard"
            >
              <ArrowLeftIcon size={17} />
            </button>
            <h1 className="v-topbar-title">
              {isRu ? "Настройки" : "Settings"}
            </h1>
          </div>
        </header>

        <main className="v-settings-body">
          <div className="v-settings-groups">
            {/* Group 1: ODOMETER */}
            <section>
              <h2 className="v-settings-group-lbl">ODOMETER</h2>
              <div className="v-settings-card">
                <div className="v-settings-row">
                  <span className="v-settings-row-title">
                    {isRu ? "Темп баланса" : "Balance Tempo"}
                  </span>
                  <fieldset className="v-seg" aria-label="Balance Tempo">
                    {TEMPO_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={
                          uiSettings.odometerTempo === opt.id
                            ? "v-seg-btn v-seg-btn-active"
                            : "v-seg-btn"
                        }
                        aria-pressed={uiSettings.odometerTempo === opt.id}
                        onClick={() => {
                          clickSound();
                          onUpdateUiSettings({ odometerTempo: opt.id });
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </fieldset>
                </div>

                <div className="v-settings-row">
                  <span className="v-settings-row-title">
                    {isRu ? "Звуковые эффекты" : "Sound Effects"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={uiSettings.soundEffects}
                    aria-label="Sound Effects"
                    className="v-hw-toggle"
                    onClick={() => {
                      const nextSound = !uiSettings.soundEffects;
                      unlockVeltiAudio();
                      if (nextSound) playMechanicalClick(true, "key");
                      onUpdateUiSettings({ soundEffects: nextSound });
                    }}
                  >
                    <span className="v-hw-toggle-knob" />
                  </button>
                </div>
              </div>
            </section>

            {/* Group 2: GENERAL */}
            <section>
              <h2 className="v-settings-group-lbl">GENERAL</h2>
              <div className="v-settings-card">
                <div className="v-settings-row">
                  <span className="v-settings-row-title">
                    {isRu ? "Автоблокировка" : "Auto-Lock"}
                  </span>
                  <fieldset className="v-seg" aria-label="Auto-Lock">
                    {AUTO_LOCK_OPTIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={
                          autoLockMinutes === mins
                            ? "v-seg-btn v-seg-btn-active"
                            : "v-seg-btn"
                        }
                        aria-pressed={autoLockMinutes === mins}
                        onClick={() => {
                          clickSound();
                          onSavePrefs({ autoLockMinutes: mins });
                        }}
                      >
                        {mins}m
                      </button>
                    ))}
                  </fieldset>
                </div>

                <div className="v-settings-row">
                  <span className="v-settings-row-title">
                    {isRu ? "Язык" : "Language"}
                  </span>
                  <fieldset className="v-seg" aria-label="Language">
                    {LANG_OPTIONS.map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        className={
                          uiSettings.language === lang
                            ? "v-seg-btn v-seg-btn-active"
                            : "v-seg-btn"
                        }
                        aria-pressed={uiSettings.language === lang}
                        onClick={() => {
                          clickSound();
                          onUpdateUiSettings({ language: lang });
                        }}
                      >
                        {lang}
                      </button>
                    ))}
                  </fieldset>
                </div>

                <div className="v-settings-row">
                  <span className="v-settings-row-title">
                    {isRu ? "Режим окна" : "Window Mode"}
                  </span>
                  <span className="v-settings-row-value">Side Panel</span>
                </div>
              </div>
            </section>

            {/* Group 3: TRADING */}
            <section>
              <h2 className="v-settings-group-lbl">TRADING</h2>
              <div className="v-settings-card">
                <button
                  type="button"
                  className="v-settings-row-btn"
                  aria-expanded={presetsOpen}
                  onClick={() => {
                    clickSound();
                    setPresetsOpen((o) => !o);
                  }}
                >
                  <span className="v-settings-row-title">
                    {isRu ? "Пресеты и слиппедж" : "Presets & Slippage"}
                  </span>
                  <span className="v-settings-row-accent">
                    <span>
                      {primaryPreset} SOL · {slippagePct}%
                    </span>
                    <ChevronRightIcon size={13} />
                  </span>
                </button>

                {presetsOpen ? (
                  <div className="v-settings-subpanel">
                    <div>
                      <span className="v-field-label">Buy Presets (SOL)</span>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(4, 1fr)",
                          gap: 6,
                        }}
                      >
                        {([0, 1, 2, 3] as const).map((idx) => (
                          <input
                            key={`buy-${idx}-${hudSettings.buyPresets[idx]}`}
                            type="number"
                            step="0.01"
                            min="0.0001"
                            className="v-input"
                            style={{
                              minHeight: 34,
                              borderRadius: 4,
                              border: "1px solid var(--velti-border-default)",
                              background: "var(--velti-bg-card)",
                              textAlign: "center",
                              padding: "0 4px",
                            }}
                            defaultValue={hudSettings.buyPresets[idx]}
                            onBlur={(e) =>
                              handleChangeBuyPreset(idx, e.target.value)
                            }
                            aria-label={`Preset ${idx + 1} SOL`}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="v-field-label">Sell Presets (%)</span>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(4, 1fr)",
                          gap: 6,
                        }}
                      >
                        {([0, 1, 2, 3] as const).map((idx) => (
                          <input
                            key={`sell-${idx}-${hudSettings.sellPresets[idx]}`}
                            type="number"
                            step="1"
                            min="1"
                            max="100"
                            className="v-input"
                            style={{
                              minHeight: 34,
                              borderRadius: 4,
                              border: "1px solid var(--velti-border-default)",
                              background: "var(--velti-bg-card)",
                              textAlign: "center",
                              padding: "0 4px",
                            }}
                            defaultValue={hudSettings.sellPresets[idx]}
                            onBlur={(e) =>
                              handleChangeSellPreset(idx, e.target.value)
                            }
                            aria-label={`Sell Preset ${idx + 1} %`}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="v-field-label">Slippage</span>
                      <div className="v-seg" style={{ width: "100%" }}>
                        {[1, 2.5, 5, 10].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            style={{ flex: 1, color: "#FFFFFF" }}
                            className={
                              hudSettings.slippagePct === pct
                                ? "v-seg-btn v-seg-btn-active"
                                : "v-seg-btn"
                            }
                            onClick={() => {
                              clickSound();
                              if (onUpdateHudSettings) {
                                onUpdateHudSettings({ slippagePct: pct });
                              } else {
                                onSavePrefs({
                                  slippageBps: Math.round(pct * 100),
                                });
                              }
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="v-settings-row">
                  <span className="v-settings-row-title">Paper Trading</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={paperEnabled}
                    aria-label="Paper Trading"
                    className="v-hw-toggle"
                    disabled={busy}
                    onClick={() => {
                      clickSound();
                      onSavePaperConfig?.({
                        enabled: !paperEnabled,
                        startingSol: paperStartingSol,
                      });
                    }}
                  >
                    <span className="v-hw-toggle-knob" />
                  </button>
                </div>

                {paperEnabled ? (
                  <div className="v-settings-subpanel">
                    <div>
                      <span className="v-field-label">
                        {isRu
                          ? "Стартовый баланс (SOL)"
                          : "Starting Balance (SOL)"}
                      </span>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 72px",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <div className="v-seg" style={{ width: "100%" }}>
                          {PAPER_SOL_PRESETS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              style={{ flex: 1, color: "#FFFFFF" }}
                              className={
                                paperStartingSol === amt
                                  ? "v-seg-btn v-seg-btn-active"
                                  : "v-seg-btn"
                              }
                              onClick={() => {
                                clickSound();
                                onSavePaperConfig?.({
                                  enabled: true,
                                  startingSol: amt,
                                  reset: true,
                                });
                              }}
                            >
                              {amt}
                            </button>
                          ))}
                        </div>
                        <input
                          key={`paper-start-${paperStartingSol}`}
                          type="number"
                          step="0.1"
                          min="0.01"
                          max="100000"
                          placeholder="SOL"
                          aria-label="Custom Paper SOL"
                          className="v-input"
                          style={{
                            minHeight: 32,
                            borderRadius: 4,
                            border: "1px solid var(--velti-border-default)",
                            background: "var(--velti-bg-card)",
                            textAlign: "center",
                            padding: "0 6px",
                          }}
                          defaultValue={
                            isCustomPaperStart ? paperStartingSol : ""
                          }
                          onBlur={(e) =>
                            handlePaperCustomBalance(e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span className="v-settings-row-value tabular">
                        {isRu ? "Баланс:" : "Balance:"}{" "}
                        {paperBalanceSol.toFixed(
                          paperBalanceSol < 1 && paperBalanceSol > 0 ? 4 : 2,
                        )}{" "}
                        SOL
                      </span>
                      <button
                        type="button"
                        className="v-btn-compact-orange"
                        disabled={busy}
                        onClick={() => {
                          clickSound();
                          onSavePaperConfig?.({
                            enabled: true,
                            startingSol: paperStartingSol,
                            reset: true,
                          });
                        }}
                      >
                        {isRu ? "Сброс" : "Reset"}
                      </button>
                    </div>
                  </div>
                ) : null}

                <button
                  type="button"
                  className="v-settings-row-btn"
                  aria-expanded={terminalsOpen}
                  onClick={() => {
                    clickSound();
                    setTerminalsOpen((o) => !o);
                  }}
                >
                  <span className="v-settings-row-title">
                    {isRu ? "Терминалы" : "Supported Terminals"}
                  </span>
                  <span className="v-settings-row-accent">
                    <span>
                      {enabledTerminalCount}/{TRADING_PLATFORMS.length}
                    </span>
                    <ChevronRightIcon size={13} />
                  </span>
                </button>

                {terminalsOpen ? (
                  <div className="v-settings-subpanel">
                    <div className="v-terminals-grid">
                      {TRADING_PLATFORMS.map((platform) => {
                        const on =
                          uiSettings.enabledTerminals[platform] !== false;
                        return (
                          <button
                            key={platform}
                            type="button"
                            aria-pressed={on}
                            className={
                              on
                                ? "v-terminal-chip v-terminal-chip-on"
                                : "v-terminal-chip"
                            }
                            onClick={() => handleToggleTerminal(platform)}
                          >
                            {PLATFORM_LABELS[platform]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="v-settings-row">
                  <span className="v-settings-row-title">HUD Dock</span>
                  <div
                    style={{
                      display: "inline-flex",
                      gap: 6,
                      alignItems: "center",
                    }}
                  >
                    {activeTab ? (
                      <button
                        type="button"
                        className="v-seg-btn"
                        style={{
                          border: "1px solid var(--velti-border-default)",
                          height: 28,
                        }}
                        disabled={hudBusy}
                        onClick={() => {
                          clickSound();
                          onToggleHud();
                        }}
                        aria-label={hudOpen ? "Hide HUD" : "Open HUD"}
                      >
                        {hudOpen ? "Hide" : "Open"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="v-btn-compact-orange"
                      onClick={() => {
                        clickSound();
                        onResetHudPosition();
                      }}
                    >
                      {isRu ? "Сброс" : "Reset"}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {errorMsg ? (
              <div className="v-error-box" role="alert">
                {errorMsg}
              </div>
            ) : null}

            {noticeMsg ? (
              <div className="v-status-toast" role="status">
                {noticeMsg}
              </div>
            ) : null}
          </div>

          {/* Danger Action anchored near bottom */}
          <button
            type="button"
            className="v-btn-danger"
            onClick={() => {
              clickSound();
              onChangeExportKind("solana");
            }}
          >
            {isRu ? "Экспорт приватного ключа" : "Export Private Key"}
          </button>
        </main>

        {/* Flat, opaque, non-blurred slide-up confirmation drawer */}
        {exportKind !== null ? (
          <div
            className="v-drawer-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Export Secret Confirmation"
          >
            <div className="v-drawer-panel">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 600,
                    color: "var(--velti-text-white)",
                  }}
                >
                  {exportKind === "mnemonic"
                    ? "Export Recovery Phrase"
                    : "Export Private Key"}
                </span>
                <button
                  type="button"
                  className="v-text-link"
                  onClick={() => {
                    onHideSecret();
                    onChangeExportKind(null);
                  }}
                >
                  Close
                </button>
              </div>

              <div className="v-import-tabs">
                <button
                  type="button"
                  className={
                    exportKind === "solana"
                      ? "v-import-tab v-import-tab-active"
                      : "v-import-tab"
                  }
                  onClick={() => {
                    onHideSecret();
                    onChangeExportKind("solana");
                  }}
                >
                  Private Key
                </button>
                <button
                  type="button"
                  className={
                    exportKind === "mnemonic"
                      ? "v-import-tab v-import-tab-active"
                      : "v-import-tab"
                  }
                  onClick={() => {
                    onHideSecret();
                    onChangeExportKind("mnemonic");
                  }}
                >
                  Recovery Phrase
                </button>
              </div>

              {revealedSecret ? (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}
                >
                  <div
                    className="v-deposit-addr-box"
                    style={{
                      textAlign: "left",
                      fontSize: 12.5,
                      borderColor: "var(--velti-border-danger)",
                    }}
                  >
                    {revealedSecret}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 8,
                    }}
                  >
                    <button
                      type="button"
                      className="v-btn-secondary"
                      onClick={() => onCopySecret(revealedSecret)}
                    >
                      {copiedSecret ? (
                        <CheckIcon size={14} />
                      ) : (
                        <CopyIcon size={14} />
                      )}
                      <span>{copiedSecret ? "Copied" : "Copy"}</span>
                    </button>
                    <button
                      type="button"
                      className="v-btn-primary"
                      onClick={() => {
                        onHideSecret();
                        onChangeExportKind(null);
                      }}
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={onExportSecret}
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}
                >
                  <div>
                    <label
                      htmlFor="velti-export-pass"
                      className="v-field-label"
                    >
                      VAULT PASSWORD
                    </label>
                    <div className="v-input-wrap">
                      <input
                        id="velti-export-pass"
                        type={showExportPw ? "text" : "password"}
                        className="v-input"
                        value={exportPassword}
                        onChange={(e) => onChangeExportPassword(e.target.value)}
                        placeholder="Enter vault password"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="v-input-action"
                        onClick={() => setShowExportPw((s) => !s)}
                        aria-label={
                          showExportPw ? "Hide password" : "Show password"
                        }
                      >
                        {showExportPw ? (
                          <EyeOffIcon size={15} />
                        ) : (
                          <EyeIcon size={15} />
                        )}
                      </button>
                    </div>
                  </div>

                  {errorMsg ? (
                    <div className="v-error-box" role="alert">
                      {errorMsg}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    className="v-btn-danger"
                    disabled={busy || exportPassword.length === 0}
                  >
                    {busy ? "Verifying..." : "Reveal Secret"}
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
