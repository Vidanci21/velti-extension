import type React from "react";

interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

export function ArrowLeftIcon({
  size = 16,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12.5 8H3.5M3.5 8L7.5 4M3.5 8L7.5 12"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function ArrowRightIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function PlusIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M7 2.25V11.75M2.25 7H11.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function EyeIcon({
  size = 15,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M1.5 8C2.9 5.2 5.2 3.8 8 3.8C10.8 3.8 13.1 5.2 14.5 8C13.1 10.8 10.8 12.2 8 12.2C5.2 12.2 2.9 10.8 1.5 8Z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function EyeOffIcon({
  size = 15,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M2.2 2.2L13.8 13.8M6.5 4.05C7 3.88 7.5 3.8 8 3.8C10.8 3.8 13.1 5.2 14.5 8C13.8 9.4 12.8 10.45 11.6 11.15M9.4 12C8.95 12.13 8.48 12.2 8 12.2C5.2 12.2 2.9 10.8 1.5 8C2.25 6.5 3.3 5.4 4.55 4.7"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function CheckIcon({
  size = 13,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M3.2 8.4L6.4 11.6L12.8 4.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function CopyIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="5.5"
        y="5.5"
        width="8"
        height="8"
        rx="1.2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M10.5 5.5V3.5C10.5 2.95 10.05 2.5 9.5 2.5H3.5C2.95 2.5 2.5 2.95 2.5 3.5V9.5C2.5 10.05 2.95 10.5 3.5 10.5H5.5"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

export function LockIcon({
  size = 15,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3.25"
        y="7.25"
        width="9.5"
        height="6.5"
        rx="1.4"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M5.5 7.25V5.25C5.5 3.87 6.62 2.75 8 2.75C9.38 2.75 10.5 3.87 10.5 5.25V7.25"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

/** Crisp 6-tooth mechanical gear icon matching 03-dashboard.png */
export function GearIcon({
  size = 15,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6.7 1.75H9.3L9.75 3.3C10.22 3.46 10.66 3.71 11.05 4.02L12.6 3.6L13.9 5.85L12.75 6.98C12.82 7.31 12.85 7.65 12.85 8C12.85 8.35 12.82 8.69 12.75 9.02L13.9 10.15L12.6 12.4L11.05 11.98C10.66 12.29 10.22 12.54 9.75 12.7L9.3 14.25H6.7L6.25 12.7C5.78 12.54 5.34 12.29 4.95 11.98L3.4 12.4L2.1 10.15L3.25 9.02C3.18 8.69 3.15 8.35 3.15 8C3.15 7.65 3.18 7.31 3.25 6.98L2.1 5.85L3.4 3.6L4.95 4.02C5.34 3.71 5.78 3.46 6.25 3.3L6.7 1.75Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
}

export function WarningIcon({
  size = 15,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 2.1L14.2 13.2H1.8L8 2.1Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M8 6.2V9.3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
      <rect x="7.25" y="10.6" width="1.5" height="1.5" fill="currentColor" />
    </svg>
  );
}

export function DepositIcon({
  size = 16,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 2.5V10.5M8 10.5L4.75 7.25M8 10.5L11.25 7.25M3 13.25H13"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WithdrawIcon({
  size = 16,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 10.5V2.5M8 2.5L4.75 5.75M8 2.5L11.25 5.75M3 13.25H13"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HistoryIcon({
  size = 16,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.45" />
      <path
        d="M8 4.8V8.1L10.3 9.5"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronRightIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6 3.5L10.5 8L6 12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function ChevronDownIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M4 6L8 10L12 6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function ClipboardIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M5.5 3H3.5C2.95 3 2.5 3.45 2.5 4V13C2.5 13.55 2.95 14 3.5 14H12.5C13.05 14 13.5 13.55 13.5 13V4C13.5 3.45 13.05 3 12.5 3H10.5"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <rect
        x="5.5"
        y="1.75"
        width="5"
        height="2.5"
        rx="0.6"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

/** Solana triple-bar geometric mark (monochrome/currentColor — NO purple) */
export function SolanaMarkIcon({
  size = 18,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M5.2 16.55C5.42 16.32 5.73 16.2 6.05 16.2H20.1C20.62 16.2 20.88 16.82 20.52 17.18L18.18 19.52C17.96 19.74 17.65 19.86 17.33 19.86H3.28C2.76 19.86 2.5 19.24 2.86 18.88L5.2 16.55Z"
        fill="currentColor"
      />
      <path
        d="M5.2 4.48C5.42 4.26 5.73 4.14 6.05 4.14H20.1C20.62 4.14 20.88 4.76 20.52 5.12L18.18 7.45C17.96 7.68 17.65 7.8 17.33 7.8H3.28C2.76 7.8 2.5 7.18 2.86 6.82L5.2 4.48Z"
        fill="currentColor"
      />
      <path
        d="M18.18 10.48C17.96 10.26 17.65 10.14 17.33 10.14H3.28C2.76 10.14 2.5 10.76 2.86 11.12L5.2 13.45C5.42 13.68 5.73 13.8 6.05 13.8H20.1C20.62 13.8 20.88 13.18 20.52 12.82L18.18 10.48Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Monochrome scalloped verified checkmark (#2C303D — NO purple/green) */
export function VerifiedBadgeIcon({
  size = 14,
  className,
}: IconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 1.4L9.75 2.55L11.85 2.65L12.65 4.6L14.3 5.95L13.95 8L14.3 10.05L12.65 11.4L11.85 13.35L9.75 13.45L8 14.6L6.25 13.45L4.15 13.35L3.35 11.4L1.7 10.05L2.05 8L1.7 5.95L3.35 4.6L4.15 2.65L6.25 2.55L8 1.4Z"
        fill="#2C303D"
      />
      <path
        d="M5.4 8.15L7.15 9.9L10.7 6.35"
        stroke="#0A0A0A"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface TokenAvatarProps {
  readonly symbol: string;
  readonly isNative?: boolean;
  readonly size?: number;
}

/**
 * Desaturated/monochrome circular token icon with white rounded-square
 * Solana chain mini-badge at bottom-right for SPL tokens (matching 03-dashboard.png).
 */
export function TokenAvatar({
  symbol,
  isNative = false,
  size = 38,
}: TokenAvatarProps): React.ReactElement {
  const sym = symbol.toUpperCase();
  const showSolMini = !isNative && sym !== "SOL";

  return (
    <span
      className="v-token-avatar"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span
        className={`v-token-circle ${sym === "SOL" ? "v-token-circle-sol" : "v-token-circle-spl"}`}
        style={{ width: size, height: size }}
      >
        {sym === "SOL" ? (
          <SolanaMarkIcon size={Math.round(size * 0.54)} />
        ) : sym === "USDC" ? (
          <svg
            width={Math.round(size * 0.64)}
            height={Math.round(size * 0.64)}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M7.6 5.2C4.6 6.7 3.2 10.1 4.1 13.4C4.7 15.8 6.4 17.6 8.5 18.6M16.4 5.2C19.4 6.7 20.8 10.1 19.9 13.4C19.3 15.8 17.6 17.6 15.5 18.6"
              stroke="#EAE5DC"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <path
              d="M12 6.8V17.2M14.3 9.4C14.3 8.4 13.3 7.8 12 7.8C10.7 7.8 9.8 8.4 9.8 9.4C9.8 10.5 10.8 11 12.1 11.4C13.5 11.8 14.5 12.4 14.5 13.6C14.5 14.7 13.4 15.4 12 15.4C10.6 15.4 9.6 14.7 9.6 13.7"
              stroke="#FFFFFF"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
        ) : sym === "USDT" ? (
          <svg
            width={Math.round(size * 0.6)}
            height={Math.round(size * 0.6)}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M5.5 6.5H18.5M12 6.5V18"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="square"
            />
            <ellipse
              cx="12"
              cy="11.8"
              rx="6.8"
              ry="2.2"
              stroke="#D5D7DE"
              strokeWidth="1.5"
            />
          </svg>
        ) : (
          <span className="v-token-fallback-text">{sym.slice(0, 3)}</span>
        )}
      </span>
      {showSolMini ? (
        <span className="v-token-chain-mini">
          <SolanaMarkIcon size={10} />
        </span>
      ) : null}
    </span>
  );
}
