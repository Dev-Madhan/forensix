/**
 * Shared Motion Design System for the Forensix Reports Dashboard.
 *
 * Clear library ownership:
 * - GSAP: SVG chart geometry (bar growth, line drawing, donut arc sweep, center count-up).
 * - Framer Motion ("motion/react"): containers, tooltips, legend states, table rows.
 * - Recharts: layout, axes, ticks, hit-testing only (isAnimationActive={false}).
 */

export const REPORTS_MOTION_DURATION = {
  instant: 0.1,
  hover: 0.15,
  tooltip: 0.16,
  micro: 0.2,
  entrance: 0.35,
  dataTransition: 0.55,
  barGrowth: 0.8,
  countUp: 0.9,
  donutReveal: 1.2,
  lineDraw: 1.2,
} as const;

export const REPORTS_MOTION_EASE = {
  framer: [0.22, 1, 0.36, 1] as const,
  gsapOut: "power2.out",
  gsapStrongOut: "power3.out",
  gsapInOut: "power2.inOut",
} as const;

export const REPORTS_CONTAINER_VARIANTS = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: REPORTS_MOTION_DURATION.entrance,
      ease: REPORTS_MOTION_EASE.framer,
    },
  },
};

export const REPORTS_LEGEND_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 4 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: REPORTS_MOTION_DURATION.micro,
      delay: Math.min(index * 0.035, 0.24),
      ease: REPORTS_MOTION_EASE.framer,
    },
  }),
};

export const REPORTS_TABLE_ROW_VARIANTS = {
  hidden: { opacity: 0, y: 5 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.28,
      delay: Math.min(index * 0.03, 0.24),
      ease: REPORTS_MOTION_EASE.framer,
    },
  }),
};

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Generates an SVG path for a rounded-top bar growing strictly from baseline.
 * Keeps top corner radius crisp and undistorted even at small heights.
 */
export function buildRoundedTopBarPath(
  x: number,
  baselineY: number,
  width: number,
  height: number,
  radius = 5
): string {
  if (height <= 0 || width <= 0) return "";
  const r = Math.min(radius, width / 2, height);
  const topY = baselineY - height;
  return [
    `M ${x},${baselineY}`,
    `L ${x},${topY + r}`,
    `Q ${x},${topY} ${x + r},${topY}`,
    `L ${x + width - r},${topY}`,
    `Q ${x + width},${topY} ${x + width},${topY + r}`,
    `L ${x + width},${baselineY}`,
    "Z",
  ].join(" ");
}

/**
 * Converts polar angle (degrees, 90 = 12 o'clock, decreasing clockwise) to SVG Cartesian point.
 */
function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy - radius * Math.sin(rad),
  };
}

/**
 * Builds an exact donut sector SVG path (Recharts angle convention: 90 = top, clockwise).
 * Renders a completely seamless continuous ring when |endDeg - startDeg| >= 359.5.
 */
export function buildDonutSectorPath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startDeg: number,
  endDeg: number
): string {
  const sweep = Math.abs(startDeg - endDeg);
  if (sweep <= 0.05 || outerRadius <= innerRadius) return "";

  if (sweep >= 359.5) {
    // Two 180° outer arcs + two 180° inner arcs with evenodd-safe winding = zero seam
    const oTop = polarToCartesian(cx, cy, outerRadius, 90);
    const oBot = polarToCartesian(cx, cy, outerRadius, -90);
    const iTop = polarToCartesian(cx, cy, innerRadius, 90);
    const iBot = polarToCartesian(cx, cy, innerRadius, -90);
    return [
      `M ${oTop.x} ${oTop.y}`,
      `A ${outerRadius} ${outerRadius} 0 1 1 ${oBot.x} ${oBot.y}`,
      `A ${outerRadius} ${outerRadius} 0 1 1 ${oTop.x} ${oTop.y}`,
      "Z",
      `M ${iTop.x} ${iTop.y}`,
      `A ${innerRadius} ${innerRadius} 0 1 0 ${iBot.x} ${iBot.y}`,
      `A ${innerRadius} ${innerRadius} 0 1 0 ${iTop.x} ${iTop.y}`,
      "Z",
    ].join(" ");
  }

  const startOuter = polarToCartesian(cx, cy, outerRadius, startDeg);
  const endOuter = polarToCartesian(cx, cy, outerRadius, endDeg);
  const startInner = polarToCartesian(cx, cy, innerRadius, endDeg);
  const endInner = polarToCartesian(cx, cy, innerRadius, startDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  // Clockwise sweep when startDeg > endDeg (sweep flag 1 for outer, 0 for inner return)
  const outerSweep = startDeg > endDeg ? 1 : 0;
  const innerSweep = startDeg > endDeg ? 0 : 1;

  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} ${outerSweep} ${endOuter.x} ${endOuter.y}`,
    `L ${startInner.x} ${startInner.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} ${innerSweep} ${endInner.x} ${endInner.y}`,
    "Z",
  ].join(" ");
}

/**
 * Generates clean integer Y-axis ticks for any non-negative peak value.
 * Prevents skipping integer 1 on single-report datasets (returns [0, 1, 2]).
 */
export function computeIntegerYTicks(peak: number): {
  yDomainMax: number;
  yTicks: number[];
} {
  if (!Number.isFinite(peak) || peak <= 0) {
    return { yDomainMax: 4, yTicks: [0, 1, 2, 3, 4] };
  }
  if (peak <= 3) {
    const max = Math.max(2, Math.ceil(peak));
    const ticks: number[] = [];
    for (let i = 0; i <= max; i++) ticks.push(i);
    return { yDomainMax: max, yTicks: ticks };
  }
  if (peak <= 6) {
    const max = Math.ceil(peak);
    const ticks: number[] = [];
    for (let i = 0; i <= max; i++) ticks.push(i);
    return { yDomainMax: max, yTicks: ticks };
  }
  const rawStep = Math.ceil(peak / 4);
  const step =
    rawStep <= 2
      ? 2
      : rawStep <= 5
      ? 5
      : rawStep <= 10
      ? 10
      : Math.ceil(rawStep / 5) * 5;
  const max = Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  return { yDomainMax: max, yTicks: ticks };
}
