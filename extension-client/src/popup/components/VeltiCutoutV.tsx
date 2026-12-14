import type React from "react";

export interface VeltiCutoutVProps {
  readonly width?: number;
  readonly height?: number;
  readonly className?: string;
}

/**
 * Exact tilted trapezoid cutout "V" logo (-7.8deg, #EAE5DC + #FF4D00).
 * Render ONLY on 01 · Onboarding wordmark and 04 · Deposit QR center.
 */
export function VeltiCutoutV({
  width = 48,
  height = 49,
  className,
}: VeltiCutoutVProps): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox="0 0 108 110"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <polygon points="26,31 99,21 83,92 55,96" fill="#FF4D00" />
      <polygon points="18,25 91,15 75,86 47,90" fill="#EAE5DC" />
      <circle cx="62" cy="27" r="0.9" fill="#C7BFA9" />
      <circle cx="32" cy="44" r="0.8" fill="#C7BFA9" />
      <circle cx="77" cy="59" r="0.9" fill="#C7BFA9" />
      <circle cx="46" cy="72" r="0.8" fill="#C7BFA9" />
      <g transform="rotate(-7.8 55 52)">
        <path
          d="M27 30H53V34.5L47.5 36.2L57.5 68.5L68.5 36.2L63 34.5V30H82V34.5L75.5 36.5L60.2 80H52.2L34.5 36.5L27 34.5V30Z"
          fill="#1D1C1A"
        />
      </g>
    </svg>
  );
}
