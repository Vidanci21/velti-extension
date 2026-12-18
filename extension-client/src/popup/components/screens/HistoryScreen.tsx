import type React from "react";
import { useMemo, useState } from "react";
import {
  PLATFORM_LABELS,
  SOLANA_CHAIN_CONFIG,
} from "../../../../../shared-contracts/api-types";
import type { TradeHistoryEntry } from "../../../shared/popupProtocol";
import { playMechanicalClick, unlockVeltiAudio } from "../../utils/soundEngine";
import type { VeltiLanguage } from "../../utils/veltiSettings";
import { ArrowLeftIcon } from "../Icons";

export interface HistoryScreenProps {
  readonly trades: readonly TradeHistoryEntry[];
  readonly paperEnabled: boolean;
  readonly soundEffects: boolean;
  readonly language: VeltiLanguage;
  readonly onBack: () => void;
  readonly onClearHistory: (mode?: "paper" | "live") => void;
}

type HistoryFilter = "all" | "live" | "paper";

const formatSol = (val: number): string => {
  const abs = Math.abs(val);
  if (abs === 0) return "0.00";
  if (abs < 0.1) return val.toFixed(4);
  if (abs < 1) return val.toFixed(3);
  return val.toFixed(2);
};

const formatUsd = (val: number): string =>
  `$${val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: val > 0 && val < 0.01 ? 4 : 2,
  })}`;

const formatTime = (ts: number, isRu: boolean): string => {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return isRu ? `${dd}.${mo} ${hh}:${mm}` : `${mo}/${dd} ${hh}:${mm}`;
};

export function HistoryScreen({
  trades,
  paperEnabled,
  soundEffects,
  language,
  onBack,
  onClearHistory,
}: HistoryScreenProps): React.ReactElement {
  const isRu = language === "RU";
  const [filter, setFilter] = useState<HistoryFilter>(
    paperEnabled ? "paper" : "all",
  );
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    if (filter === "all") return trades;
    return trades.filter((t) => t.mode === filter);
  }, [trades, filter]);

  const summary = useMemo(() => {
    let volume = 0;
    let saved = 0;
    for (const item of filtered) {
      volume += item.volumeUsd;
      saved += item.savedUsd;
    }
    return { count: filtered.length, volume, saved };
  }, [filtered]);

  const withClick = (fn: () => void) => () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    fn();
  };

  return (
    <div className="v-frame v-anim-forward" data-screen="history">
      <div className="v-shell">
        <header className="v-topbar">
          <div className="v-topbar-left">
            <button
              type="button"
              className="v-back-btn"
              onClick={withClick(onBack)}
              aria-label="Back to dashboard"
            >
              <ArrowLeftIcon size={17} />
            </button>
            <h1 className="v-topbar-title">
              {isRu ? "История сделок" : "Trade History"}
            </h1>
          </div>

          {filtered.length > 0 ? (
            confirmClear ? (
              <div style={{ display: "inline-flex", gap: 8 }}>
                <button
                  type="button"
                  className="v-text-link"
                  style={{ color: "var(--velti-border-danger)" }}
                  onClick={withClick(() => {
                    setConfirmClear(false);
                    onClearHistory(filter === "all" ? undefined : filter);
                  })}
                >
                  {isRu ? "Подтвердить?" : "Confirm?"}
                </button>
                <button
                  type="button"
                  className="v-text-link"
                  onClick={withClick(() => setConfirmClear(false))}
                >
                  {isRu ? "Отмена" : "Cancel"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="v-text-link"
                onClick={withClick(() => setConfirmClear(true))}
              >
                {isRu ? "Очистить" : "Clear"}
              </button>
            )
          ) : null}
        </header>

        <main className="v-page-scroll">
          <div className="v-hist-tabs" role="tablist" aria-label="History mode">
            {(
              [
                ["all", isRu ? "Все" : "All"],
                ["live", "Live"],
                ["paper", "Paper"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                className={
                  filter === id
                    ? "v-import-tab v-import-tab-active"
                    : "v-import-tab"
                }
                onClick={withClick(() => {
                  setConfirmClear(false);
                  setFilter(id);
                })}
              >
                {label}
              </button>
            ))}
          </div>

          {summary.count > 0 ? (
            <div className="v-hist-summary">
              <div className="v-hist-sum-cell">
                <span className="v-hist-sum-lbl">
                  {isRu ? "Сделок" : "Trades"}
                </span>
                <span className="v-hist-sum-val tabular">{summary.count}</span>
              </div>
              <div className="v-hist-sum-cell">
                <span className="v-hist-sum-lbl">
                  {isRu ? "Объём" : "Volume"}
                </span>
                <span className="v-hist-sum-val tabular">
                  {formatUsd(summary.volume)}
                </span>
              </div>
              <div className="v-hist-sum-cell">
                <span className="v-hist-sum-lbl">
                  {isRu ? "Сэкономлено" : "Saved"}
                </span>
                <span className="v-hist-sum-val v-hist-sum-saved tabular">
                  {formatUsd(summary.saved)}
                </span>
              </div>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <div className="v-hist-empty">
              <div className="v-hist-empty-title">
                {isRu ? "Сделок пока нет" : "No trades yet"}
              </div>
              <div className="v-hist-empty-sub">
                {filter === "paper"
                  ? isRu
                    ? "Сделки из Paper Trading появятся здесь автоматически."
                    : "Paper Trading swaps will appear here automatically."
                  : isRu
                    ? "Выполненные сделки из HUD будут сохраняться здесь."
                    : "Swaps executed via the Velti HUD will appear here."}
              </div>
            </div>
          ) : (
            <ul className="v-hist-list">
              {filtered.map((item) => {
                const isBuy = item.side === "buy";
                const hasPnl = !isBuy && item.pnlSol !== undefined;
                const pnlUp = (item.pnlSol ?? 0) >= 0;
                const explorerUrl =
                  item.mode === "live" &&
                  item.signature &&
                  !item.signature.startsWith("PAPER_")
                    ? `${SOLANA_CHAIN_CONFIG.explorerTxUrl}${encodeURIComponent(item.signature)}`
                    : null;

                const content = (
                  <>
                    <div className="v-hist-left">
                      <div className="v-hist-top-row">
                        <span
                          className={
                            isBuy
                              ? "v-hist-side v-hist-side-buy"
                              : "v-hist-side v-hist-side-sell"
                          }
                        >
                          {isBuy
                            ? isRu
                              ? "КУПЛЯ"
                              : "BUY"
                            : isRu
                              ? "ПРОДАЖА"
                              : "SELL"}
                        </span>
                        <span className="v-hist-sym">{item.symbol}</span>
                        {filter === "all" && item.mode === "paper" ? (
                          <span className="v-hist-tag">PAPER</span>
                        ) : null}
                      </div>
                      <div className="v-hist-sub">
                        {PLATFORM_LABELS[item.platform]} ·{" "}
                        {formatTime(item.timestamp, isRu)}
                      </div>
                    </div>

                    <div className="v-hist-right">
                      <div className="v-hist-amt tabular">
                        {formatSol(item.amountSol)} SOL
                      </div>
                      {hasPnl ? (
                        <div
                          className={`v-hist-meta tabular ${
                            pnlUp ? "v-delta-up" : "v-delta-down"
                          }`}
                        >
                          {pnlUp ? "+" : "-"}
                          {formatSol(Math.abs(item.pnlSol!))} SOL
                          {item.pnlPct !== undefined
                            ? ` (${pnlUp ? "+" : ""}${item.pnlPct.toFixed(1)}%)`
                            : ""}
                        </div>
                      ) : (
                        <div className="v-hist-meta tabular">
                          {formatUsd(item.volumeUsd)}
                          {item.savedUsd > 0
                            ? ` · ${isRu ? "сэкон." : "saved"} ${formatUsd(item.savedUsd)}`
                            : ""}
                        </div>
                      )}
                    </div>
                  </>
                );

                return (
                  <li key={item.id}>
                    {explorerUrl ? (
                      <a
                        href={explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="v-hist-card v-hist-card-link"
                      >
                        {content}
                      </a>
                    ) : (
                      <div className="v-hist-card">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </main>
      </div>
    </div>
  );
}
