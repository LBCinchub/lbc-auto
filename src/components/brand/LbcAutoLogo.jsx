import React from "react";

// Single approved LBC Auto platform mark (orange radial node logo).
// Never use for tenant/shop logos.
//
// LBC_AUTO_LOGO_SRC is the approved artwork with its black background field
// removed: alpha keyed from the artwork's own luminance, colours
// un-premultiplied. The mark's colours and shape are pixel-exact —
// compositing it over black reproduces the approved original (max
// per-channel diff 1 from rounding). Background removal only: no redraw,
// recolour, crop or shape change, and the original lbc-auto-logo-v1.png is
// untouched. With a true transparent background the mark sits directly on
// any surface, dark or light — no black tile and no blend mode anywhere.
export const LBC_AUTO_LOGO_SRC = "/brand/lbc-auto-logo-v1-transparent.png";

const SIZES = { xxs: 20, xs: 28, sm: 36, md: 48, lg: 72, xl: 96 };

export default function LbcAutoLogo({ size = "sm", className = "", style }) {
  const px = SIZES[size] || SIZES.sm;
  return (
    <span
      className={className}
      style={{ width: px, height: px, display: "inline-flex", flexShrink: 0, ...style }}
    >
      <img src={LBC_AUTO_LOGO_SRC} alt="LBC Auto" width={px} height={px} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
    </span>
  );
}
