import React from "react";

// THE single source of truth for the LBC Auto platform mark in this app
// (orange radial node logo). Every rendered LBC Auto logo — landing nav
// and footer, app sidebar, boot/loading screens, auth screens, onboarding,
// AI chat header, error screens — goes through this component, and the
// canonical artwork path lives only here. To change the platform logo,
// replace the rendition file below (or repoint this constant) and every
// surface updates at once. Never use for tenant/shop logos.
//
// THE CANONICAL ASSET is the transparent rendition,
// /brand/lbc-auto-logo-v1-transparent.png: the approved artwork with its
// black background field removed (alpha keyed from the artwork's own
// luminance, colours un-premultiplied). The mark's colours and shape are
// pixel-exact — compositing it over black reproduces the approved
// original (max per-channel diff 1 from rounding). Background removal
// only: no redraw, recolour, crop or shape change, and the original
// lbc-auto-logo-v1.png is untouched. With a true transparent background
// the mark sits directly on any surface, dark or light — no black tile
// and no blend mode anywhere. Static references that cannot render a
// component (the index.html boot splash and JSON-LD logo) point at this
// same canonical transparent file.
export const LBC_AUTO_LOGO_SRC = "/brand/lbc-auto-logo-v1-transparent.png";

// navc/nav/xxl added Dec 31, 2026 to match lbc.network's LbcLogo scale:
// sidebar header 56px (its scrolled-nav size), landing nav 64px, landing
// footer 112px — the mark big and readable on every public surface.
const SIZES = { xxs: 20, xs: 28, sm: 36, md: 48, navc: 56, nav: 64, lg: 72, xl: 96, xxl: 112 };

export { SIZES as LBC_AUTO_LOGO_SIZES };

// breathe: opt-in breathing glow (see .lbc-auto-logo-breathe in
// src/index.css) for the landing nav/footer and the expanded sidebar
// header — calm by default so dense placements (chat header, collapsed
// rail, auth/loading) stay still, and off entirely under reduced-motion.
export default function LbcAutoLogo({ size = "sm", className = "", style, breathe = false }) {
  const px = SIZES[size] || SIZES.sm;
  return (
    <span
      className={`${breathe ? "lbc-auto-logo-breathe " : ""}${className}`}
      style={{ width: px, height: px, display: "inline-flex", flexShrink: 0, ...style }}
    >
      <img src={LBC_AUTO_LOGO_SRC} alt="LBC Auto" width={px} height={px} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
    </span>
  );
}
