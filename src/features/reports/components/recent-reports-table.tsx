"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Download, FileText } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ReportStatusBadge, ReportTypeBadge } from "./report-badges";
import { ReportActionsMenu } from "./report-actions-menu";
import { ReportsPagination } from "./reports-pagination";
import { ReportsEmptyState, ReportsNoMatchesState } from "./reports-states";
import {
  formatReportTimestamp,
  type ForensicReportFormat,
  type ReportListItem,
} from "../metadata";
import { REPORTS_TABLE_ROW_VARIANTS } from "../motion";

interface RecentReportsTableProps {
  title?: string;
  description?: string;
  showViewAll?: boolean;
  reports: ReportListItem[];
  totalCount: number;
  currentPage: number;
  pageSize: number;
  isLoading?: boolean;
  hasActiveFilters?: boolean;
  onPageChange: (page: number) => void;
  onGenerateClick: () => void;
  onClearFilters?: () => void;
  onView: (report: ReportListItem) => void;
  onPreview: (report: ReportListItem) => void;
  onDownload: (report: ReportListItem, format?: ForensicReportFormat) => void;
  onMutate: (
    report: ReportListItem,
    action: "archive" | "restore" | "regenerate"
  ) => Promise<void>;
  onDelete: (report: ReportListItem) => Promise<void>;
}

function getDisabledDownloadReason(report: ReportListItem): string {
  if (report.status === "PROCESSING") return "Report is still processing.";
  if (report.status === "PENDING") return "Report is queued and not yet ready.";
  if (report.status === "FAILED")
    return report.errorMessage || "Generation failed. Regenerate from Actions menu.";
  return "Report file is not currently available.";
}

export function RecentReportsTable({
  title = "Recent Reports",
  description = "Latest generated reports and their status.",
  showViewAll = true,
  reports,
  totalCount,
  currentPage,
  pageSize,
  isLoading = false,
  hasActiveFilters = false,
  onPageChange,
  onGenerateClick,
  onClearFilters,
  onView,
  onPreview,
  onDownload,
  onMutate,
  onDelete,
}: RecentReportsTableProps) {
  const reducedMotion = useReducedMotion();
  const knownIdsRef = React.useRef<Set<string> | null>(null);
  const [recentIds, setRecentIds] = React.useState<Set<string>>(new Set());

  // Highlight genuinely newly inserted rows arriving via real-time updates
  React.useEffect(() => {
    const currentSet = new Set(reports.map((r) => r.id));
    if (knownIdsRef.current === null) {
      knownIdsRef.current = currentSet;
      return;
    }

    const added: string[] = [];
    for (const r of reports) {
      if (!knownIdsRef.current.has(r.id)) added.push(r.id);
    }
    knownIdsRef.current = currentSet;

    if (added.length > 0 && added.length <= 3) {
      let clearTimer: ReturnType<typeof setTimeout> | null = null;
      const raf = requestAnimationFrame(() => {
        setRecentIds(new Set(added));
        clearTimer = setTimeout(() => setRecentIds(new Set()), 1400);
      });
      return () => {
        cancelAnimationFrame(raf);
        if (clearTimer) clearTimeout(clearTimer);
      };
    }
  }, [reports]);

  return (
    <Card className="flex min-w-0 flex-col overflow-hidden rounded-xl border-2 border-border/70 bg-card/75 p-0 shadow-xs">
      <CardHeader className="flex flex-col gap-2 border-b-2 border-border/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <FileText aria-hidden="true" className="size-4 shrink-0 text-[#665AEF]" />
            <CardTitle className="font-heading text-sm font-semibold tracking-tight text-foreground sm:text-base">
              {title}
            </CardTitle>
          </div>
          <CardDescription className="text-xs text-muted-foreground">
            {description}
          </CardDescription>
        </div>

        {showViewAll && (
          <Link
            href="/dashboard/reports/all"
            className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#a594fd] transition-colors hover:text-[#c4b8ff]"
          >
            <span>View all reports</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        )}
      </CardHeader>

      <CardContent className="p-0">
        {isLoading ? (
          <div className="flex flex-col gap-3 px-4 py-4 sm:px-6">
            {Array.from({ length: Math.min(pageSize, 5) }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : reports.length === 0 ? (
          hasActiveFilters && onClearFilters ? (
            <ReportsNoMatchesState onClearFilters={onClearFilters} />
          ) : (
            <ReportsEmptyState onGenerateClick={onGenerateClick} />
          )
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border/40 hover:bg-transparent">
                    <TableHead className="h-10 px-6 text-xs font-medium text-muted-foreground">
                      Report ID
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Title
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Type
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Generated By
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Date
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Status
                    </TableHead>
                    <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
                      Download
                    </TableHead>
                    <TableHead className="h-10 px-6 text-right text-xs font-medium text-muted-foreground">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reports.map((report, index) => {
                    const canDownload =
                      (report.status === "COMPLETED" ||
                        report.status === "ARCHIVED") &&
                      report.storageAvailable;
                    const isNewlyAdded = recentIds.has(report.id);

                    return (
                      <motion.tr
                        key={report.id}
                        data-slot="table-row"
                        custom={index}
                        variants={REPORTS_TABLE_ROW_VARIANTS}
                        initial={reducedMotion ? false : "hidden"}
                        animate="visible"
                        className={cn(
                          "border-b border-border/40 transition-colors duration-150 hover:bg-muted/40",
                          isNewlyAdded && "bg-[#665AEF]/[0.09] transition-[background-color] duration-700"
                        )}
                      >
                        <TableCell className="px-6 py-3 text-[13px] font-medium text-foreground tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onView(report)}
                              className="cursor-pointer transition-colors hover:text-[#a594fd]"
                            >
                              {report.reportNumber}
                            </button>
                            <span className="rounded border border-border/80 bg-secondary/50 px-1 py-0 text-[10px] font-medium text-muted-foreground">
                              v{report.version}
                            </span>
                            {report.sourceUpdatedSinceGeneration && (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <span
                                      aria-label="Source data updated since snapshot"
                                      className="size-1.5 shrink-0 rounded-full bg-amber-400"
                                    />
                                  }
                                />
                                <TooltipContent>
                                  Source record updated since v{report.version} snapshot
                                </TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-[260px] px-3 py-3 text-[13px] text-foreground">
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  onClick={() => onView(report)}
                                  className="block w-full truncate text-left cursor-pointer transition-colors hover:text-[#a594fd]"
                                />
                              }
                            >
                              {report.title}
                            </TooltipTrigger>
                            <TooltipContent>{report.title}</TooltipContent>
                          </Tooltip>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <ReportTypeBadge type={report.type} />
                        </TableCell>
                        <TableCell className="px-3 py-3 text-[13px] text-secondary-foreground">
                          {report.generatedByRole
                            ? report.generatedByRole.charAt(0) +
                              report.generatedByRole.slice(1).toLowerCase()
                            : report.generatedByName}
                        </TableCell>
                        <TableCell className="px-3 py-3 text-[13px] text-secondary-foreground tabular-nums">
                          {formatReportTimestamp(report.createdAt)}
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <ReportStatusBadge status={report.status} />
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          {canDownload ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onDownload(report)}
                              className="h-8 gap-1.5 rounded-lg border-2 border-border/80 bg-secondary/40 px-3 text-xs font-medium text-foreground hover:border-border hover:bg-secondary/80 cursor-pointer"
                            >
                              <Download data-icon="inline-start" className="size-3.5" />
                              <span>Download</span>
                            </Button>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger render={<span className="inline-flex" />}>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled
                                  className="h-8 gap-1.5 rounded-lg border-2 border-border/60 bg-secondary/20 px-3 text-xs font-medium text-muted-foreground"
                                >
                                  <Download data-icon="inline-start" className="size-3.5" />
                                  <span>Download</span>
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {getDisabledDownloadReason(report)}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </TableCell>
                        <TableCell className="px-6 py-3 text-right">
                          <ReportActionsMenu
                            report={report}
                            onView={onView}
                            onPreview={onPreview}
                            onDownload={onDownload}
                            onMutate={onMutate}
                            onDelete={onDelete}
                          />
                        </TableCell>
                      </motion.tr>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="flex flex-col divide-y divide-border/40 md:hidden">
              {reports.map((report, index) => {
                const canDownload =
                  (report.status === "COMPLETED" ||
                    report.status === "ARCHIVED") &&
                  report.storageAvailable;
                const isNewlyAdded = recentIds.has(report.id);

                return (
                  <motion.div
                    key={report.id}
                    custom={index}
                    variants={REPORTS_TABLE_ROW_VARIANTS}
                    initial={reducedMotion ? false : "hidden"}
                    animate="visible"
                    className={cn(
                      "flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150",
                      isNewlyAdded && "bg-[#665AEF]/[0.09] transition-[background-color] duration-700"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onView(report)}
                            className="text-left text-xs font-medium text-[#a594fd] tabular-nums"
                          >
                            {report.reportNumber}
                          </button>
                          <span className="rounded border border-border/80 bg-secondary/50 px-1 text-[10px] font-medium text-muted-foreground tabular-nums">
                            v{report.version}
                          </span>
                          {report.sourceUpdatedSinceGeneration && (
                            <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-400">
                              Updated
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onView(report)}
                          className="truncate text-left text-sm font-medium text-foreground"
                        >
                          {report.title}
                        </button>
                      </div>
                      <ReportActionsMenu
                        report={report}
                        onView={onView}
                        onPreview={onPreview}
                        onDownload={onDownload}
                        onMutate={onMutate}
                        onDelete={onDelete}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <ReportTypeBadge type={report.type} />
                      <ReportStatusBadge status={report.status} />
                    </div>

                    <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                      <span className="truncate">
                        {report.generatedByName} · {formatReportTimestamp(report.createdAt)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!canDownload}
                        onClick={() => onDownload(report)}
                        className="h-8 shrink-0 gap-1.5 rounded-lg border-2 border-border/80 bg-secondary/40 px-2.5 text-xs text-foreground"
                      >
                        <Download data-icon="inline-start" className="size-3.5" />
                        <span>Download</span>
                      </Button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}

        <ReportsPagination
          currentPage={currentPage}
          pageSize={pageSize}
          totalCount={totalCount}
          onPageChange={onPageChange}
          disabled={isLoading}
        />
      </CardContent>
    </Card>
  );
}
