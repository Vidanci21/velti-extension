import type React from "react";
import { useState } from "react";

export interface SeedBackupCardProps {
  readonly mnemonic: string;
  readonly copied: boolean;
  readonly onCopy: () => void;
  readonly onConfirmSaved: () => void;
}

export function SeedBackupCard({
  mnemonic,
  copied,
  onCopy,
  onConfirmSaved,
}: SeedBackupCardProps): React.ReactElement {
  const [acknowledged, setAcknowledged] = useState(false);
  const words = mnemonic
    .trim()
    .split(/\s+/)
    .map((word, idx) => ({ id: `${idx + 1}:${word}`, num: idx + 1, word }));

  return (
    <div className="ag-card space-y-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[12px] font-extrabold">
            12-Word Recovery Phrase
          </h2>
          <p className="text-[10px]" style={{ color: "var(--tx2)" }}>
            Required backup before depositing SOL
          </p>
        </div>
        <button
          type="button"
          onClick={onCopy}
          className="ag-btn px-2.5 py-1 text-[10px] font-bold"
        >
          {copied ? "Copied" : "Copy Seed Phrase"}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {words.map((entry) => (
          <div
            key={entry.id}
            className="ag-subpanel ag-mono px-2 py-1.5 text-[10px]"
          >
            <span style={{ color: "var(--tx3)" }}>{entry.num}.</span>{" "}
            <span className="font-bold">{entry.word}</span>
          </div>
        ))}
      </div>

      <label
        className="ag-subpanel flex cursor-pointer items-center gap-2 p-2 text-[10px]"
        style={{ color: "var(--tx)" }}
      >
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
        <span className="font-semibold">
          I saved my 12-word recovery phrase offline
        </span>
      </label>

      <button
        type="button"
        disabled={!acknowledged}
        onClick={onConfirmSaved}
        className="ag-btn-primary w-full py-2 text-[11px] font-extrabold disabled:opacity-45"
      >
        I Saved My Phrase
      </button>
    </div>
  );
}
