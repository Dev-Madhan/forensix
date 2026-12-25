/**
 * Motion constants matching Forensix Reports & Cases motion identity.
 * - GSAP: scoped gallery entrance stagger.
 * - Framer Motion ("motion/react"): page fade, category underline, hover zoom,
 *   list/grid crossfade, inspector slide-in, table rows.
 */

export const EVIDENCE_MOTION_EASE = {
  framer: [0.22, 1, 0.36, 1] as const,
  gsapOut: "power3.out",
} as const;

export const EVIDENCE_MOTION_DURATION = {
  hover: 0.22,
  viewSwitch: 0.24,
  entrance: 0.34,
  itemEntrance: 0.4,
  inspector: 0.32,
} as const;

export const EVIDENCE_PAGE_VARIANTS = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: EVIDENCE_MOTION_DURATION.entrance,
      ease: EVIDENCE_MOTION_EASE.framer,
    },
  },
};

export const EVIDENCE_ROW_VARIANTS = {
  hidden: { opacity: 0, y: 5 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.26,
      delay: Math.min(index * 0.025, 0.22),
      ease: EVIDENCE_MOTION_EASE.framer,
    },
  }),
};

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
