import React from "react";

// Single approved LBC Auto platform mark (orange radial node logo on its original black background).
// Never use for tenant/shop logos.
export const LBC_AUTO_LOGO_SRC = "/brand/lbc-auto-logo-v1.png";

const SIZES = { xxs: 20, xs: 28, sm: 36, md: 48, lg: 72, xl: 96 };

// Default presentation (`blend={false}`): the approved artwork on its black
// tile, exactly as approved — the only safe presentation on light surfaces.
// Blended presentation (`blend`): for dark surfaces only. The artwork file
// is untouched; mix-blend-mode: screen makes its baked-in black transparent
// against the dark background so the mark melts into the surface instead of
// sitting in a visible black box. Screen blend is only safe on dark
// backgrounds — on a light surface it would wash the mark out — so
// light-surface usages keep the default.
export default function LbcAutoLogo({ size = "sm", className = "", style, blend = false }) {
  const px = SIZES[size] || SIZES.sm;
  if (blend) {
    return (
      <span
        className={className}
        style={{ width: px, height: px, display: "inline-flex", flexShrink: 0, ...style }}
      >
        <img src={LBC_AUTO_LOGO_SRC} alt="LBC Auto" width={px} height={px} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", mixBlendMode: "screen" }} />
      </span>
    );
  }
  return (
    <span
      className={className}
      style={{ width: px, height: px, background: "#000", borderRadius: Math.round(px * 0.22), overflow: "hidden", display: "inline-flex", flexShrink: 0, ...style }}
    >
      <img src={LBC_AUTO_LOGO_SRC} alt="LBC Auto" width={px} height={px} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
    </span>
  );
}
