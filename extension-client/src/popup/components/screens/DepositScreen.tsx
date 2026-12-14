import type React from "react";
import { useState } from "react";
import { playMechanicalClick, unlockVeltiAudio } from "../../utils/soundEngine";
import type { VeltiLanguage } from "../../utils/veltiSettings";
import { ArrowLeftIcon, CheckIcon, CopyIcon, WarningIcon } from "../Icons";
import { QrCode } from "../QrCode";
import { VeltiCutoutV } from "../VeltiCutoutV";

export interface DepositScreenProps {
  readonly walletAddress: string;
  readonly copied: boolean;
  readonly soundEffects: boolean;
  readonly language: VeltiLanguage;
  readonly onBack: () => void;
  readonly onCopy: () => void;
}

/** Strictly ONLY these 3 approved slogans cycle on click */
const DEPOSIT_SLOGANS = [
  "FUEL THE VAULT",
  "LOAD THE CLIP",
  "FEED THE ODOMETER",
] as const;

export function DepositScreen({
  walletAddress,
  copied,
  soundEffects,
  language,
  onBack,
  onCopy,
}: DepositScreenProps): React.ReactElement {
  const [sloganIdx, setSloganIdx] = useState(0);
  const [recoilKey, setRecoilKey] = useState(0);

  const isRu = language === "RU";
  const currentSlogan = DEPOSIT_SLOGANS[sloganIdx] ?? DEPOSIT_SLOGANS[0];

  const triggerRecoil = () => {
    setRecoilKey((k) => k + 1);
  };

  const handleCycleSlogan = () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    setSloganIdx((i) => (i + 1) % DEPOSIT_SLOGANS.length);
    triggerRecoil();
  };

  const handleCopy = () => {
    unlockVeltiAudio();
    playMechanicalClick(soundEffects, "key");
    triggerRecoil();
    onCopy();
  };

  return (
    <div className="v-frame v-anim-forward" data-screen="deposit">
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
              {isRu ? "Пополнение" : "Deposit"}
            </h1>
          </div>
        </header>

        <main className="v-deposit-body">
          {/* Clickable kicker sticker cycling strictly the 3 approved slogans */}
          <button
            type="button"
            className="v-deposit-sticker"
            onClick={handleCycleSlogan}
            data-testid="velti-deposit-slogan"
          >
            {currentSlogan}
          </button>

          {/* Centered White QR Card framed by 4 sharp L-shaped #FF4D00 corner brackets */}
          <button
            type="button"
            className="v-qr-stage"
            onMouseEnter={triggerRecoil}
            onClick={handleCopy}
            aria-label="Solana deposit QR code — click to copy address"
            style={{
              border: 0,
              background: "transparent",
              cursor: "pointer",
            }}
          >
            <span className="v-qr-bracket v-qr-bracket-tl" aria-hidden="true" />
            <span className="v-qr-bracket v-qr-bracket-tr" aria-hidden="true" />
            <span className="v-qr-bracket v-qr-bracket-bl" aria-hidden="true" />
            <span className="v-qr-bracket v-qr-bracket-br" aria-hidden="true" />

            <div className="v-qr-card">
              <QrCode
                value={walletAddress}
                pixelSize={184}
                centerQuietModules={9}
              />
              <div
                key={recoilKey}
                className={
                  recoilKey > 0
                    ? "v-qr-center-v v-qr-center-v-recoil"
                    : "v-qr-center-v"
                }
              >
                <VeltiCutoutV width={44} height={45} />
              </div>
            </div>
          </button>

          <div className="v-deposit-caption">
            Solana Network · SOL &amp; SPL
          </div>

          {/* Bottom address readout, warning, and primary CTA */}
          <div className="v-deposit-bottom">
            <div
              className="v-deposit-addr-box"
              data-testid="velti-deposit-address"
            >
              {walletAddress}
            </div>

            <div className="v-notice">
              <span className="v-notice-icon">
                <WarningIcon size={15} />
              </span>
              <span>
                {isRu
                  ? "Отправляйте на этот адрес только Solana (SOL) или SPL-токены."
                  : "Send only Solana (SOL) or SPL tokens to this address."}
              </span>
            </div>

            <button
              type="button"
              className="v-btn-primary"
              onClick={handleCopy}
            >
              {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
              <span>
                {copied
                  ? isRu
                    ? "Скопировано"
                    : "Copied"
                  : isRu
                    ? "Скопировать адрес"
                    : "Copy Address"}
              </span>
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
