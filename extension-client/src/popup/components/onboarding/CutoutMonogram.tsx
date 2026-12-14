import type React from "react";
import vTileUrl from "../../assets/ransom/v.png";
import vBackingUrl from "../../assets/ransom/v-backing.png";
import wTileUrl from "../../assets/ransom/w.png";
import wBackingUrl from "../../assets/ransom/w-backing.png";

export interface CutoutMonogramProps {
  readonly glyph: "W" | "V";
  readonly backingSnapped: boolean;
  readonly reducedMotion?: boolean;
}

export const V_TILE_WIDTH = 63;
export const V_TILE_HEIGHT = 78;
export const W_TILE_WIDTH = 78;
export const W_TILE_HEIGHT = 57;

export function CutoutMonogram({
  glyph,
  backingSnapped,
  reducedMotion = false,
}: CutoutMonogramProps): React.ReactElement {
  const isV = glyph === "V";
  const width = isV ? V_TILE_WIDTH : W_TILE_WIDTH;
  const height = isV ? V_TILE_HEIGHT : W_TILE_HEIGHT;
  const tileSrc = isV ? vTileUrl : wTileUrl;
  const backingSrc = isV ? vBackingUrl : wBackingUrl;

  return (
    <span
      style={{
        position: "relative",
        display: "inline-block",
        width: `${width}px`,
        height: `${height}px`,
        flexShrink: 0,
        transform: "rotate(-4deg)",
      }}
      aria-hidden="true"
    >
      {/* Independent #FF4D00 hard-offset cutout silhouette */}
      <img
        src={backingSrc}
        alt=""
        width={width}
        height={height}
        draggable={false}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: `${width}px`,
          height: `${height}px`,
          display: "block",
          pointerEvents: "none",
          transform: backingSnapped
            ? "translate3d(4px, 3.5px, 0)"
            : "translate3d(0px, 0px, 0)",
          opacity: backingSnapped ? 1 : 0,
          transition: reducedMotion
            ? "none"
            : "transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 90ms linear",
        }}
      />

      {/* Velti-graded photographic ransom cutout tile */}
      <img
        src={tileSrc}
        alt=""
        width={width}
        height={height}
        draggable={false}
        style={{
          position: "relative",
          width: `${width}px`,
          height: `${height}px`,
          display: "block",
          pointerEvents: "none",
        }}
      />
    </span>
  );
}
