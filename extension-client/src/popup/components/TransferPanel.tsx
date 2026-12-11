import type React from "react";
import type {
  BuildSolanaTransferResponse,
  TokenBalanceItem,
} from "../../../../shared-contracts/api-types";

export interface TransferPanelProps {
  readonly mode: "deposit" | "withdraw";
  readonly walletAddress: string;
  readonly balances: readonly TokenBalanceItem[];
  readonly selectedAsset: string;
  readonly recipient: string;
  readonly amount: string;
  readonly pendingBuild: BuildSolanaTransferResponse | null;
  readonly lastTxUrl: string | null;
  readonly copiedDeposit: boolean;
  readonly busy: boolean;
  readonly onCopyDeposit: () => void;
  readonly onChangeAsset: (asset: string) => void;
  readonly onChangeRecipient: (val: string) => void;
  readonly onChangeAmount: (val: string) => void;
  readonly onBuildTransfer: () => void;
  readonly onConfirmTransfer: () => void;
  readonly onCancelPending: () => void;
  readonly onClose: () => void;
}

export function TransferPanel({
  mode,
  walletAddress,
  balances,
  selectedAsset,
  recipient,
  amount,
  pendingBuild,
  lastTxUrl,
  copiedDeposit,
  busy,
  onCopyDeposit,
  onChangeAsset,
  onChangeRecipient,
  onChangeAmount,
  onBuildTransfer,
  onConfirmTransfer,
  onCancelPending,
  onClose,
}: TransferPanelProps): React.ReactElement {
  if (mode === "deposit") {
    return (
      <div className="ag-card space-y-2.5 p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-extrabold">Deposit SOL</span>
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] font-bold"
            style={{ color: "var(--tx3)" }}
          >
            Close
          </button>
        </div>
        <div className="ag-subpanel ag-mono break-all p-2.5 text-[10px] font-semibold">
          {walletAddress}
        </div>
        <button
          type="button"
          onClick={onCopyDeposit}
          className="ag-btn-primary w-full py-1.5 text-[11px] font-extrabold"
        >
          {copiedDeposit ? "Copied Address" : "Copy Address"}
        </button>
        <p className="text-[9px]" style={{ color: "var(--tx2)" }}>
          Send SOL or SPL tokens on Solana mainnet to this isolated vault.
        </p>
      </div>
    );
  }

  return (
    <div className="ag-card space-y-2.5 p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-extrabold">Withdraw SOL / SPL</span>
        <button
          type="button"
          onClick={onClose}
          className="text-[10px] font-bold"
          style={{ color: "var(--tx3)" }}
        >
          Close
        </button>
      </div>

      <select
        aria-label="Send asset"
        value={selectedAsset}
        disabled={busy}
        onChange={(e) => {
          onCancelPending();
          onChangeAsset(e.target.value);
        }}
        className="ag-input w-full px-2.5 py-1.5 text-[11px] font-bold"
      >
        <option value="native">SOL (Native)</option>
        {balances
          .filter((item) => !item.isNative && item.address)
          .map((item) => (
            <option
              key={item.address ?? item.symbol}
              value={item.address ?? ""}
            >
              {item.symbol} ({item.uiBalance})
            </option>
          ))}
      </select>

      <input
        type="text"
        value={recipient}
        disabled={busy}
        onChange={(e) => {
          onCancelPending();
          onChangeRecipient(e.target.value);
        }}
        placeholder="Recipient Solana address..."
        className="ag-input ag-mono w-full px-2.5 py-1.5 text-[11px]"
      />

      <input
        type="text"
        value={amount}
        disabled={busy}
        onChange={(e) => {
          onCancelPending();
          onChangeAmount(e.target.value);
        }}
        placeholder="Amount (e.g. 0.1)"
        className="ag-input ag-mono w-full px-2.5 py-1.5 text-[11px]"
      />

      {pendingBuild ? (
        <div className="ag-subpanel space-y-2 p-2.5 text-[10px]">
          <div className="flex justify-between">
            <span style={{ color: "var(--tx2)" }}>Protocol Fee</span>
            <span className="ag-mono font-bold" style={{ color: "var(--low)" }}>
              0 SOL (0%)
            </span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: "var(--tx2)" }}>Network Fee</span>
            <span className="ag-mono font-bold">
              {(Number(pendingBuild.estimatedNetworkFeeLamports) / 1e9).toFixed(
                6,
              )}{" "}
              SOL
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={onCancelPending}
              className="ag-btn py-1.5 text-[10px] font-bold"
            >
              Edit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirmTransfer}
              className="ag-btn-primary py-1.5 text-[10px] font-extrabold disabled:opacity-50"
            >
              {busy ? "Sending..." : "Confirm & Sign"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy || !recipient.trim() || !amount.trim()}
          onClick={onBuildTransfer}
          className="ag-btn-primary w-full py-1.5 text-[11px] font-extrabold disabled:opacity-50"
        >
          {busy ? "Building..." : "Build Transfer"}
        </button>
      )}

      {lastTxUrl && (
        <div className="ag-subpanel flex items-center justify-between px-2.5 py-1.5 text-[10px]">
          <span style={{ color: "var(--low)" }}>Transfer broadcast</span>
          <a
            href={lastTxUrl}
            target="_blank"
            rel="noreferrer"
            className="font-bold underline"
            style={{ color: "var(--ac-tx)" }}
          >
            Solscan
          </a>
        </div>
      )}
    </div>
  );
}
