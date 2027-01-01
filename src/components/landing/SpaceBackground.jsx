import React, { useMemo } from 'react';

/**
 * Site wallpaper — a deep-space universe built from the owner-approved
 * LBC Network logo palette. Every colour below is an exact value already
 * established on the site / sampled from the logo artwork in PR #5
 * (azure #2E9BFF / #7DB9FF / #0A74EA, violet #A34FE0 / #7510C9, warm
 * #F08A1D / #F5A83D / #D8580A, teal #17A398 / #0E8A85, base #05080F) —
 * shades are made with opacity, never with re-picked hues.
 *
 * Composition:
 *  - a fixed, calm starfield + soft nebula gas clouds behind every
 *    section, faint enough that text stays perfectly readable;
 *  - a rich hero field (exported as HeroSpaceField): dense layered
 *    stars, a milky-way band, stronger nebula clouds, and the
 *    connected-node motif reading as a constellation among the stars.
 *
 * Static-first and canvas-free: stars are deterministic SVG points
 * (seeded LCG, identical on every render). The only motion is a subtle
 * opacity twinkle on a few stars, defined in index.css and fully
 * disabled under prefers-reduced-motion. Pointer-transparent, aria-hidden.
 */

// Deterministic pseudo-random generator so the field is identical on
// every render (no layout shift, no flicker).
function lcg(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const W = 1440;
const H = 810;

/* ---------------------------------- stars --------------------------------- */

// Star colour temperatures, weighted — all exact palette values.
const STAR_COLORS = [
  '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF',
  '#7DB9FF', '#7DB9FF', '#2E9BFF',
  '#F5A83D', '#F5A83D',
  '#A34FE0',
];

function haloIdFor(color, idPrefix) {
  if (color === '#F5A83D' || color === '#F08A1D') return `${idPrefix}-halo-warm`;
  if (color === '#7DB9FF' || color === '#2E9BFF') return `${idPrefix}-halo-azure`;
  return `${idPrefix}-halo-white`;
}

/**
 * Build one star layer.
 * opts: rMin/rMax radius, oMin/oMax opacity, twinkleChance (0..1),
 * band: null, or { slope, intercept, spread } to cluster the stars
 * along a diagonal milky-way band instead of uniformly.
 */
function buildStars(count, seed, opts) {
  const rand = lcg(seed);
  const { rMin, rMax, oMin, oMax, twinkleChance = 0, band = null } = opts;
  return Array.from({ length: count }, (_, i) => {
    const x = rand() * W;
    let y;
    if (band) {
      // gaussian-ish falloff around the band's centre line
      const g = (rand() + rand() + rand()) / 3 - 0.5;
      y = band.slope * x + band.intercept + g * 2 * band.spread;
      y = Math.max(4, Math.min(H - 4, y));
    } else {
      y = rand() * H;
    }
    const twinkle =
      rand() < twinkleChance
        ? { dur: 3.5 + rand() * 4.5, delay: -rand() * 9 }
        : null;
    return {
      key: i,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      r: Math.round((rMin + rand() * (rMax - rMin)) * 100) / 100,
      color: STAR_COLORS[Math.floor(rand() * STAR_COLORS.length)],
      o: Math.round((oMin + rand() * (oMax - oMin)) * 100) / 100,
      twinkle,
    };
  });
}

function StarCircles({ stars, idPrefix, halos = false }) {
  return (
    <>
      {stars.map((s) => (
        <g key={s.key}>
          {halos && s.r >= 1.55 && (
            <circle
              cx={s.x}
              cy={s.y}
              r={s.r * 4}
              fill={`url(#${haloIdFor(s.color, idPrefix)})`}
            />
          )}
          {s.spike && (
            <>
              <line
                x1={s.x - s.r * 9}
                y1={s.y}
                x2={s.x + s.r * 9}
                y2={s.y}
                stroke="#FFFFFF"
                strokeOpacity="0.14"
                strokeWidth="1"
              />
              <line
                x1={s.x}
                y1={s.y - s.r * 9}
                x2={s.x}
                y2={s.y + s.r * 9}
                stroke="#FFFFFF"
                strokeOpacity="0.14"
                strokeWidth="1"
              />
            </>
          )}
          <circle
            cx={s.x}
            cy={s.y}
            r={s.r}
            fill={s.color}
            fillOpacity={s.o}
            className={s.twinkle ? 'star-twinkle' : undefined}
            style={
              s.twinkle
                ? { animationDuration: `${s.dur}s`, animationDelay: `${s.delay}s` }
                : undefined
            }
          />
        </g>
      ))}
    </>
  );
}

function HaloDefs({ idPrefix }) {
  return (
    <defs>
      <radialGradient id={`${idPrefix}-halo-white`}>
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
        <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.14" />
        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${idPrefix}-halo-azure`}>
        <stop offset="0%" stopColor="#7DB9FF" stopOpacity="0.55" />
        <stop offset="45%" stopColor="#2E9BFF" stopOpacity="0.14" />
        <stop offset="100%" stopColor="#2E9BFF" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${idPrefix}-halo-warm`}>
        <stop offset="0%" stopColor="#F5A83D" stopOpacity="0.5" />
        <stop offset="45%" stopColor="#F08A1D" stopOpacity="0.12" />
        <stop offset="100%" stopColor="#F08A1D" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

/**
 * Layered starfield. variant "calm" = far + mid layers only, for the
 * fixed page background; variant "hero" adds the milky-way band and a
 * bright near layer with halos and a few diffraction-spike stars.
 */
export function Starfield({ className = '', variant = 'calm', seed = 11 }) {
  const idPrefix = `sf-${variant}`;
  const layers = useMemo(() => {
    const far = buildStars(170, seed, { rMin: 0.5, rMax: 1.0, oMin: 0.18, oMax: 0.5 });
    const mid = buildStars(80, seed + 101, {
      rMin: 0.8, rMax: 1.4, oMin: 0.3, oMax: 0.7, twinkleChance: 0.14,
    });
    if (variant !== 'hero') return { far, mid };
    const band = buildStars(130, seed + 202, {
      rMin: 0.5, rMax: 1.2, oMin: 0.2, oMax: 0.65,
      band: { slope: 0.32, intercept: 30, spread: 120 },
    });
    const near = buildStars(36, seed + 303, {
      rMin: 1.3, rMax: 2.3, oMin: 0.6, oMax: 1, twinkleChance: 0.4,
    });
    // diffraction spikes on the four largest near stars
    [...near]
      .sort((a, b) => b.r - a.r)
      .slice(0, 4)
      .forEach((s) => {
        s.spike = true;
      });
    return { far, mid, band, near };
  }, [variant, seed]);

  return (
    <svg
      className={className}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <HaloDefs idPrefix={idPrefix} />
      {/* swinging stars: the far layer sways, the nearer layers drift —
          canonical keyframes in Landing.css, still under reduced-motion */}
      <g className="star-layer-sway">
        <StarCircles stars={layers.far} idPrefix={idPrefix} />
      </g>
      {layers.band && (
        <g className="star-layer-drift">
          <StarCircles stars={layers.band} idPrefix={idPrefix} />
        </g>
      )}
      <g className="star-layer-drift">
        <StarCircles stars={layers.mid} idPrefix={idPrefix} />
      </g>
      {layers.near && (
        <g className="star-layer-drift">
          <StarCircles stars={layers.near} idPrefix={idPrefix} halos />
        </g>
      )}
    </svg>
  );
}

/* --------------------------- connected nodes ------------------------------ */

const NODE_COLORS = ['#2E9BFF', '#2E9BFF', '#7DB9FF', '#A34FE0', '#7510C9', '#F08A1D', '#17A398'];
// Constellation stars lean white/azure so the linked points read as
// stars first and brand nodes second; warm + violet appear as accents.
const CONSTELLATION_COLORS = ['#FFFFFF', '#7DB9FF', '#FFFFFF', '#2E9BFF', '#7DB9FF', '#F5A83D', '#A34FE0'];

function buildNetwork(count, width, height, seed, style) {
  const rand = lcg(seed);
  const nodes = Array.from({ length: count }, (_, i) => ({
    x: Math.round(rand() * width),
    y: Math.round(rand() * height),
    r: style.rMin + rand() * (style.rMax - style.rMin),
    color: style.colors[i % style.colors.length],
    o: style.oMin + rand() * (style.oMax - style.oMin),
  }));
  const links = [];
  nodes.forEach((n, i) => {
    const near = nodes
      .map((m, j) => ({ j, d: (m.x - n.x) ** 2 + (m.y - n.y) ** 2 }))
      .filter(({ j }) => j !== i)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    near.forEach(({ j }) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!links.some((l) => l.key === key)) {
        links.push({ key, x1: n.x, y1: n.y, x2: nodes[j].x, y2: nodes[j].y });
      }
    });
  });
  return { nodes, links };
}

export function NodeNetwork({
  className = '',
  density = 26,
  seed = 7,
  viewBox = '0 0 1440 810',
  variant = 'network',
}) {
  const constellation = variant === 'constellation';
  const style = constellation
    ? { colors: CONSTELLATION_COLORS, rMin: 0.9, rMax: 1.9, oMin: 0.5, oMax: 0.95 }
    : { colors: NODE_COLORS, rMin: 1.4, rMax: 3.8, oMin: 0.25, oMax: 0.7 };
  const { nodes, links } = useMemo(
    () => buildNetwork(density, 1440, 810, seed, style),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [density, seed, constellation]
  );
  return (
    <svg
      className={className}
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {links.map((l) => (
        <line
          key={l.key}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          stroke="#7DB9FF"
          strokeOpacity={constellation ? '0.10' : '0.07'}
          strokeWidth="1"
        />
      ))}
      {nodes.map((n, i) => (
        <g key={i}>
          {constellation && n.r >= 1.6 && (
            <circle cx={n.x} cy={n.y} r={n.r * 3.6} fill={n.color} fillOpacity="0.10" />
          )}
          <circle cx={n.x} cy={n.y} r={n.r} fill={n.color} fillOpacity={n.o} />
        </g>
      ))}
    </svg>
  );
}

/* ------------------------------ hero field -------------------------------- */

/**
 * The rich deep-space field for the hero: layered nebula gas clouds in
 * the logo hues, a milky-way glow band, the dense starfield, and the
 * node constellation. Rendered inside the hero section (absolute,
 * inset-0); the section's own overflow-hidden clips it.
 */
export function HeroSpaceField() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      {/* nebula gas clouds — elliptical, tilted, layered like drifting gas */}
      <div className="absolute -top-44 right-[-10%] w-[780px] h-[560px] rounded-full bg-[#0A74EA]/[0.15] blur-3xl -rotate-12 scale-y-75" />
      <div className="absolute top-[22%] left-[-13%] w-[700px] h-[500px] rounded-full bg-[#7510C9]/[0.13] blur-3xl rotate-12 scale-y-75" />
      <div className="absolute top-[52%] right-[16%] w-[400px] h-[280px] rounded-full bg-[#0E8A85]/[0.05] blur-3xl rotate-6" />
      <div className="absolute bottom-[-20%] right-[4%] w-[480px] h-[320px] rounded-full bg-[#D8580A]/[0.06] blur-3xl -rotate-6" />
      {/* milky-way band glow, aligned with the band of stars in the field */}
      <div className="absolute top-[14%] left-[-25%] w-[150%] h-[280px] rotate-[18deg] bg-gradient-to-r from-transparent via-[#7DB9FF]/[0.055] to-transparent blur-2xl" />
      {/* stars: far + mid + band + bright near layer */}
      <Starfield variant="hero" className="absolute inset-0 w-full h-full" />
      {/* the logo's connected nodes, drawn as a constellation */}
      <NodeNetwork
        variant="constellation"
        className="absolute inset-0 w-full h-full opacity-90"
        density={24}
        seed={41}
      />
    </div>
  );
}

/* ---------------------------- page background ----------------------------- */

export default function SiteBackground() {
  return (
    <div className="lp-space fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      {/* deep-space base */}
      <div className="absolute inset-0 bg-[#05080F]" />
      {/* nebula gas clouds — azure top-right, violet mid-left, warm low-right */}
      <div className="absolute top-[-20%] right-[-12%] w-[720px] h-[720px] rounded-full bg-[#0A74EA]/[0.12] blur-3xl scale-y-90" />
      <div className="absolute top-[30%] left-[-14%] w-[620px] h-[620px] rounded-full bg-[#7510C9]/[0.09] blur-3xl rotate-12 scale-y-90" />
      <div className="absolute bottom-[-22%] right-[8%] w-[540px] h-[540px] rounded-full bg-[#D8580A]/[0.05] blur-3xl" />
      <div className="absolute bottom-[-10%] left-[22%] w-[420px] h-[420px] rounded-full bg-[#0A74EA]/[0.05] blur-3xl" />
      {/* calm starfield behind every section — far + mid layers only */}
      <Starfield variant="calm" className="absolute inset-0 w-full h-full opacity-80" />
      {/* faint node motif at the page foot */}
      <NodeNetwork
        className="absolute inset-x-0 bottom-0 w-full h-[90vh] opacity-30 [mask-image:linear-gradient(to_top,black_0%,transparent_90%)]"
        density={18}
        seed={23}
      />
    </div>
  );
}
