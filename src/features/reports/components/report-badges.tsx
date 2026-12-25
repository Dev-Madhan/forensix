"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  REPORT_STATUS_LABEL,
  REPORT_TYPE_LABEL,
  type ForensicReportStatus,
  type ForensicReportType,
} from "../metadata";
import { REPORTS_MOTION_DURATION, REPORTS_MOTION_EASE } from "../motion";

const TYPE_TEXT_COLOR: Record<ForensicReportType, string> = {
  CASE_REPORT: "text-[#a594fd]",
  SUSPECT_PROFILE: "text-blue-400",
  DATABASE_SEARCH: "text-emerald-400",
  ANALYTICS_REPORT: "text-amber-400",
  EVIDENCE_REPORT: "text-rose-400",
  SYSTEM_ACTIVITY: "text-zinc-400",
};

const STATUS_TEXT_COLOR: Record<ForensicReportStatus, string> = {
  COMPLETED: "text-emerald-400",
  PROCESSING: "text-blue-400",
  PENDING: "text-amber-400",
  FAILED: "text-rose-400",
  ARCHIVED: "text-zinc-400",
};

/**
 * Minimal plain colored text renderer for report types (no pill, border, background, or icon).
 */
export function ReportTypeBadge({
  type,
  className,
}: {
  type: ForensicReportType;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "text-[13.5px] font-medium whitespace-nowrap transition-colors duration-200",
        TYPE_TEXT_COLOR[type],
        className
      )}
    >
      {REPORT_TYPE_LABEL[type]}
    </span>
  );
}

/**
 * Minimal plain colored text renderer for report status with subtle crossfade on status changes
 * (no pill, border, background, or check icon).
 */
export function ReportStatusBadge({
  status,
  className,
}: {
  status: ForensicReportStatus;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={status}
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0 }}
        transition={{
          duration: REPORTS_MOTION_DURATION.micro,
          ease: REPORTS_MOTION_EASE.framer,
        }}
        className={cn(
          "inline-block text-[13.5px] font-medium whitespace-nowrap transition-colors duration-200",
          STATUS_TEXT_COLOR[status],
          className
        )}
      >
        {REPORT_STATUS_LABEL[status]}
      </motion.span>
    </AnimatePresence>
  );
}
