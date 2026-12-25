"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_CATEGORIES,
  EVIDENCE_CATEGORY_LABELS,
  type EvidenceCategoryCounts,
  type EvidenceCategoryTab,
} from "../types";
import { EVIDENCE_MOTION_EASE } from "../motion";

interface EvidenceCategoryTabsProps {
  activeCategory: EvidenceCategoryTab;
  counts: EvidenceCategoryCounts;
  onChange: (category: EvidenceCategoryTab) => void;
}

/**
 * Minimal text-based horizontal category tabs with muted live counts
 * and a smooth purple active underline (no bordered pills or icon cards).
 */
export function EvidenceCategoryTabs({
  activeCategory,
  counts,
  onChange,
}: EvidenceCategoryTabsProps) {
  const reducedMotion = useReducedMotion();

  return (
    <div
      role="tablist"
      aria-label="Evidence categories"
      className="no-scrollbar flex w-full items-center gap-5 overflow-x-auto border-b border-border/60"
    >
      {EVIDENCE_CATEGORIES.map((cat) => {
        const isActive = activeCategory === cat;
        const count = counts[cat] ?? 0;

        return (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(cat)}
            className={cn(
              "relative flex shrink-0 items-center gap-2 pb-3 text-[13.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:text-foreground cursor-pointer",
              isActive
                ? "text-foreground"
                : "text-muted-foreground hover:text-zinc-200"
            )}
          >
            <span>{EVIDENCE_CATEGORY_LABELS[cat]}</span>
            <span
              className={cn(
                "text-xs tabular-nums transition-colors duration-150",
                isActive ? "text-[#a594fd]" : "text-muted-foreground/75"
              )}
            >
              {count.toLocaleString()}
            </span>
            {isActive && (
              <motion.span
                layoutId="evidence-active-tab-line"
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { duration: 0.24, ease: EVIDENCE_MOTION_EASE.framer }
                }
                className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#665AEF]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
