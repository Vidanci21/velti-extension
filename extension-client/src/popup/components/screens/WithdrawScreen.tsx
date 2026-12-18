import type React from "react";
import { useMemo, useState } from "react";
import type {
  BuildSolanaTransferResponse,
  TokenBalanceItem,
} from "../../../../../shared-contracts/api-types";
import { isValidSolanaPublicKey } from "../../../shared/base58";
import { playMechanicalClick, unlockVeltiAudio } from "../../utils/soundEngine";
import type { VeltiLanguage } from "../../utils/veltiSettings";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  TokenAvatar,
} from "../Icons";

export interface WithdrawScreenProps {
  readonly balances: readonly TokenBalanceItem[];
  readonly selectedAsset: string;
  readonly recipient: string;
  readonly amount: string;
  readonly pendingBuild: BuildSolanaTransferResponse | null;
  readonly lastTxUrl: string | null;
  readonly busy: boolean;
  readonly paperEnabled?: boolean;
  readonly soundEffects: boolean;
  readonly language: VeltiLanguage;
  readonly errorMsg: string | null;
  readonly noticeMsg: string | null;
  readonly onBack: () => void;
  readonly onSwitchToLive?: () => void;
  readonly onChangeAsset: (assetId: string) => void;
  readonly onChangeRecipient: (value: string) => void;
  readonly onChangeAmount: (value: string) => void;
  readonly onBuildTransfer: () => void;
  readonly onConfirmTransfer: () => void;
  readonly onCancelPending: () => void;
}

interface SelectableAsset {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly isNative: boolean;
  readonly available: number;
  readonly priceUsd: number;
}

const EMPTY_SOL_ASSET: readonly SelectableAsset[] = [
  {
    id: "native",
    symbol: "SOL",
    name: "Solana",
    isNative: true,
    available: 0,
    priceUsd: 0,
  },
];

const PRESETS = [
  { label: "25%", ratio: 0.25 },
  { label: "50%", ratio: 0.5 },
  { label: "75%", ratio: 0.75 },
  { label: "MAX", ratio: 1 },
] as const;

export function WithdrawScreen({
  balances,
  selectedAsset,
  recipient,
  amount,
  pendingBuild,
  lastTxUrl,
  busy,
  paperEnabled = false,
  soundEffects,
  language,
  errorMsg,
  noticeMsg,
  onBack,
  onSwitchToLive,
  onChangeAsset,
  onChangeRecipient,
  onChangeAmount,
  onBuildTransfer,
  onConfirmTransfer,
  onCancelPending,
}: WithdrawScreenProps): React.ReactElement {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  const isRu = language === "RU";

  const options = useMemo<readonly SelectableAsset[]>(() => {
    if (balances.length === 0) return EMPTY_SOL_ASSET;
    return balances.map((b) => {
      const available = Number.parseFloat(b.uiBalance) || 0;
      const priceUsd =
        b.priceUsd ??
        (available > 0 && b.valueUsd
          ? b.valueUsd / available
          : b.symbol.toUpperCase() === "USDC" ||
              b.symbol.toUpperCase() === "USDT"
            ? 1
            : 0);
      return {
        id: b.isNative ? "native" : (b.address ?? b.symbol),
        symbol: b.symbol.toUpperCase(),
        name: b.isNative ? "Solana" : b.name,
        isNative: b.isNative,
        available,
        priceUsd,
      };
    });
  }, [balances]);

  const currentAsset =
    options.find((o) => o.id === selectedAsset) ?? options[0]!;

  const trimmedRecipient = recipient.trim();
  const recipientValid =
    trimmedRecipient.length > 0 && isValidSolanaPublicKey(trimmedRecipient);
  const recipientInvalid = trimmedRecipient.length > 0 && !recipientValid;

  const numericAmount = Number.parseFloat(amount) || 0;
  const amountValid =
    numericAmount > 0 && numericAmount <= currentAsset.available + 1e-9;
  const usdEstimate = numericAmount * currentAsset.priceUsd;

  const handlePaste = () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    void navigator.clipboard
      ?.readText?.()
      .then((text) => {
        if (text) onChangeRecipient(text.trim());
      })
      .catch(() => undefined);
  };

  const applyPreset = (label: string, ratio: number) => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    setActivePreset(label);
    const reserve = currentAsset.isNative ? 0.00001 : 0;
    const raw =
      ratio === 1
        ? Math.max(0, currentAsset.available - reserve)
        : currentAsset.available * ratio;
    const factor = raw >= 1 ? 100 : 10_000;
    const floored = Math.floor(raw * factor) / factor;
    const formatted =
      floored >= 1
        ? floored.toFixed(2)
        : floored.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    onChangeAmount(formatted || "0");
  };

  const ctaLabel =
    numericAmount > 0
      ? `${isRu ? "Отправить" : "Send"} ${amount.trim()} ${currentAsset.symbol}`
      : `${isRu ? "Отправить" : "Send"} ${currentAsset.symbol}`;

  return (
    <div className="v-frame v-anim-forward" data-screen="withdraw">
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
            <h1 className="v-topbar-title">{isRu ? "Вывод" : "Withdraw"}</h1>
          </div>
        </header>

        <main className="v-withdraw-body">
          <div className="v-withdraw-stack">
            {paperEnabled ? (
              <div className="v-error-box" role="status">
                <div>
                  {isRu
                    ? "Активен Paper Trading — виртуальный SOL нельзя вывести в блокчейн."
                    : "Paper Trading is active — virtual balances cannot be withdrawn on-chain."}
                </div>
                {onSwitchToLive ? (
                  <button
                    type="button"
                    className="v-text-link"
                    style={{ marginTop: 6 }}
                    onClick={onSwitchToLive}
                  >
                    {isRu ? "Перейти в Live Mode" : "Switch to Live Mode"}
                  </button>
                ) : null}
              </div>
            ) : null}
            {/* Asset Selector Dropdown */}
            <div className="v-asset-dropdown-wrap">
              <button
                type="button"
                className="v-asset-select-btn"
                onClick={() => setDropdownOpen((o) => !o)}
                aria-expanded={dropdownOpen}
                aria-haspopup="listbox"
              >
                <div className="v-asset-left">
                  <TokenAvatar
                    symbol={currentAsset.symbol}
                    isNative={currentAsset.isNative}
                    size={36}
                  />
                  <div className="v-asset-meta">
                    <span className="v-asset-name">{currentAsset.symbol}</span>
                    <span className="v-asset-bal">
                      {isRu ? "Доступно:" : "Avail:"}{" "}
                      {currentAsset.available.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 4,
                      })}
                    </span>
                  </div>
                </div>
                <span style={{ color: "var(--velti-text-secondary)" }}>
                  <ChevronDownIcon size={16} />
                </span>
              </button>

              {dropdownOpen ? (
                <div className="v-asset-select-menu" role="listbox">
                  {options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={opt.id === currentAsset.id}
                      className={
                        opt.id === currentAsset.id
                          ? "v-asset-select-option v-asset-select-option-active"
                          : "v-asset-select-option"
                      }
                      onClick={() => {
                        onChangeAsset(opt.id);
                        setActivePreset(null);
                        setDropdownOpen(false);
                      }}
                    >
                      <div className="v-asset-left">
                        <TokenAvatar
                          symbol={opt.symbol}
                          isNative={opt.isNative}
                          size={28}
                        />
                        <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {opt.symbol}
                        </span>
                      </div>
                      <span
                        className="tabular"
                        style={{
                          fontSize: 12.5,
                          color: "var(--velti-text-secondary)",
                        }}
                      >
                        {opt.available.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 4,
                        })}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* RECIPIENT ADDRESS with vertically centered solid #FF4D00 tactile Paste button */}
            <div>
              <label htmlFor="velti-send-recipient" className="v-field-label">
                {isRu ? "АДРЕС ПОЛУЧАТЕЛЯ" : "RECIPIENT ADDRESS"}
              </label>
              <div
                className={`v-input-wrap ${recipientInvalid ? "v-input-wrap-error" : ""}`}
                style={{ paddingRight: 8 }}
              >
                <input
                  id="velti-send-recipient"
                  type="text"
                  className="v-input"
                  value={recipient}
                  onChange={(e) => onChangeRecipient(e.target.value)}
                  placeholder="Solana address..."
                  autoComplete="off"
                  spellCheck={false}
                />
                {recipientValid ? (
                  <span
                    role="img"
                    aria-label="Valid Solana address"
                    style={{
                      color: "var(--velti-orange)",
                      display: "inline-flex",
                      alignItems: "center",
                      marginRight: 6,
                    }}
                  >
                    <CheckIcon size={14} />
                  </span>
                ) : null}
                <button
                  type="button"
                  className="v-btn-compact-orange"
                  onClick={handlePaste}
                >
                  {isRu ? "Вставить" : "Paste"}
                </button>
              </div>
              {recipientInvalid ? (
                <div
                  style={{
                    marginTop: 5,
                    fontSize: 11.5,
                    color: "var(--velti-border-danger)",
                  }}
                >
                  {isRu
                    ? "Некорректный Base58-адрес Solana."
                    : "Invalid Base58 Solana address."}
                </div>
              ) : null}
            </div>

            {/* Prominent Orange Amount Card (#D94100 + 0 3px 0 #7A2300) */}
            <div className="v-amount-orange-card">
              <div className="v-amount-card-top">
                <span>{isRu ? "СУММА" : "AMOUNT"}</span>
                <span>{currentAsset.symbol}</span>
              </div>

              <div>
                <input
                  id="velti-send-amount"
                  type="text"
                  inputMode="decimal"
                  className="v-amount-card-input"
                  value={amount}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                    const [head = "", ...rest] = cleaned.split(".");
                    const v =
                      rest.length > 0 ? `${head}.${rest.join("")}` : head;
                    setActivePreset(null);
                    onChangeAmount(v);
                  }}
                  placeholder="0.00"
                  aria-label="Amount"
                />
                <div className="v-amount-card-usd">
                  $
                  {usdEstimate.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
              </div>

              <div className="v-amount-presets">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={
                      activePreset === preset.label
                        ? "v-amount-preset-btn v-amount-preset-btn-active"
                        : "v-amount-preset-btn"
                    }
                    onClick={() => applyPreset(preset.label, preset.ratio)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Strictly ONLY ONE fee row: Network Fee (NO Velti Fee row) */}
            <div className="v-network-fee-row">
              <span className="v-network-fee-lbl">
                {isRu ? "Комиссия сети" : "Network Fee"}
              </span>
              <span className="v-network-fee-val">~0.000005 SOL</span>
            </div>

            {errorMsg ? (
              <div className="v-error-box" role="alert">
                {errorMsg}
              </div>
            ) : null}

            {noticeMsg ? (
              <div className="v-status-toast" role="status">
                <span>{noticeMsg}</span>
                {lastTxUrl ? (
                  <a
                    href={lastTxUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: "block",
                      marginTop: 4,
                      color: "var(--velti-orange)",
                      textDecoration: "underline",
                    }}
                  >
                    View on Explorer
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Pending build confirmation OR primary Send CTA */}
          {pendingBuild && !paperEnabled ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                className="v-btn-primary"
                disabled={busy}
                onClick={onConfirmTransfer}
              >
                {busy
                  ? "Signing..."
                  : `Confirm & Sign ${pendingBuild.amountHuman} ${currentAsset.symbol}`}
              </button>
              <button
                type="button"
                className="v-btn-secondary"
                disabled={busy}
                onClick={onCancelPending}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="v-btn-primary"
              disabled={paperEnabled || busy || !recipientValid || !amountValid}
              onClick={() => {
                unlockVeltiAudio();
                playMechanicalClick(soundEffects, "key");
                onBuildTransfer();
              }}
            >
              {paperEnabled
                ? isRu
                  ? "Недоступно в Paper Mode"
                  : "Disabled in Paper Mode"
                : busy
                  ? "Preparing..."
                  : ctaLabel}
            </button>
          )}
        </main>
      </div>
    </div>
  );
}
