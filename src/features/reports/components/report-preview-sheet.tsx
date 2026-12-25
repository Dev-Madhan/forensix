"use client";

import * as React from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  History,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { ReportStatusBadge, ReportTypeBadge } from "./report-badges";
import {
  CLASSIFICATION_LABEL,
  REPORT_TYPE_FULL_LABEL,
  formatFileSize,
  formatReportTimestamp,
  type ForensicReportFormat,
  type ReportDetailItem,
} from "../metadata";

interface ReportPreviewSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: ReportDetailItem | null;
  isLoading?: boolean;
  onDownload: (report: ReportDetailItem, format?: ForensicReportFormat) => void;
  onSelectVersion?: (reportId: string) => void;
  onRegenerate?: (report: ReportDetailItem) => Promise<void>;
}

const SOURCE_META = {
  verified_record: {
    label: "Verified Record",
    icon: UserCheck,
    className: "border-emerald-500/30 bg-emerald-500/12 text-emerald-400",
  },
  witness_statement: {
    label: "Witness Account",
    icon: FileText,
    className: "border-amber-500/30 bg-amber-500/12 text-amber-400",
  },
  investigator_note: {
    label: "Investigator Note",
    icon: FileText,
    className: "border-zinc-500/30 bg-zinc-500/12 text-zinc-300",
  },
  ai_analysis: {
    label: "AI-Assisted Analysis",
    icon: Sparkles,
    className: "border-[#665AEF]/35 bg-[#665AEF]/15 text-[#a594fd]",
  },
} as const;

export function ReportPreviewSheet({
  open,
  onOpenChange,
  report,
  isLoading = false,
  onDownload,
  onSelectVersion,
  onRegenerate,
}: ReportPreviewSheetProps) {
  const [regenerating, setRegenerating] = React.useState(false);

  const canDownload =
    report && (report.status === "COMPLETED" || report.status === "ARCHIVED");

  const handlePrint = () => {
    if (!report) return;
    window.print();
  };

  const handleRegenerateClick = async () => {
    if (!report || !onRegenerate || regenerating) return;
    setRegenerating(true);
    try {
      await onRegenerate(report);
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 border-l-2 border-border bg-card p-0 text-foreground sm:max-w-2xl"
      >
        <SheetHeader className="no-print border-b-2 border-border/60 px-6 py-4 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-[#a594fd] uppercase">
              Forensix Report Preview
            </span>
            {report && (
              <>
                <Badge
                  variant="outline"
                  className="h-5 rounded-md border-rose-500/30 bg-rose-500/12 px-2 text-[10px] font-semibold text-rose-400"
                >
                  {CLASSIFICATION_LABEL[report.classification].toUpperCase()}
                </Badge>
                <Badge
                  variant="outline"
                  className="h-5 rounded-md border-border bg-secondary/50 px-2 text-[10px] font-medium tabular-nums"
                >
                  v{report.version}
                  {!report.isLatestVersion ? " (Historical)" : ""}
                </Badge>
              </>
            )}
          </div>
          <SheetTitle className="font-heading text-lg font-semibold">
            {report ? report.title : "Loading report..."}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {report
              ? `${report.reportNumber} · ${REPORT_TYPE_FULL_LABEL[report.type]} · ${formatReportTimestamp(report.createdAt)}`
              : "Retrieving authorized report snapshot."}
          </SheetDescription>
        </SheetHeader>

        <ScrollArea className="flex-1">
          {isLoading || !report ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>Loading authorized report contents...</span>
            </div>
          ) : (
            <div
              id="forensix-report-print-sheet"
              className="flex flex-col gap-5 px-6 py-5"
            >
              {/* Print-only letterhead (invisible on screen) */}
              <div className="hidden print:flex print:flex-col print:gap-1 print:border-b print:border-zinc-300 print:pb-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-widest uppercase">
                    Forensix · AI Forensic Intelligence
                  </span>
                  <span className="text-[10px] font-bold uppercase">
                    {CLASSIFICATION_LABEL[report.classification]}
                  </span>
                </div>
                <h1 className="text-lg font-bold">{report.title}</h1>
                <p className="text-xs">
                  {report.reportNumber} · v{report.version} ·{" "}
                  {REPORT_TYPE_FULL_LABEL[report.type]} · Generated{" "}
                  {formatReportTimestamp(report.createdAt)}
                </p>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                <ReportTypeBadge type={report.type} />
                <ReportStatusBadge status={report.status} />
                <Badge
                  variant="outline"
                  className="h-6 rounded-md border-border bg-secondary/40 px-2.5 text-[11px]"
                >
                  Format: {report.format}
                </Badge>
                <Badge
                  variant="outline"
                  className="h-6 rounded-md border-border bg-secondary/40 px-2.5 text-[11px]"
                >
                  {formatFileSize(report.fileSize)}
                </Badge>
              </div>

              {report.sourceUpdatedSinceGeneration && (
                <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
                    <span>
                      Source records have changed since this v{report.version}{" "}
                      snapshot was compiled. Generating a new version preserves
                      v{report.version} intact.
                    </span>
                  </div>
                  {report.canEdit && onRegenerate && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={regenerating}
                      onClick={() => void handleRegenerateClick()}
                      className="h-8 gap-1.5 rounded-lg border-2 border-amber-500/50 bg-amber-500/20 px-3 text-xs font-medium text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                    >
                      <RefreshCw
                        className={cn(
                          "size-3.5",
                          regenerating && "animate-spin"
                        )}
                      />
                      {regenerating
                        ? "Creating version..."
                        : `Generate v${report.version + 1}`}
                    </Button>
                  )}
                </div>
              )}

              {report.versionHistory.length > 1 && (
                <div className="no-print flex flex-col gap-2 rounded-lg border-2 border-border/80 bg-background p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <History className="size-3.5 text-[#a594fd]" />
                    <span>Immutable Version History ({report.versionHistory.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {report.versionHistory.map((ver) => {
                      const active = ver.id === report.id;
                      return (
                        <button
                          key={ver.id}
                          type="button"
                          onClick={() => !active && onSelectVersion?.(ver.id)}
                          className={cn(
                            "rounded-md border-2 px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors cursor-pointer",
                            active
                              ? "border-[#665AEF] bg-[#665AEF]/15 text-[#c4b8ff]"
                              : "border-border/70 bg-card text-muted-foreground hover:border-border hover:text-foreground"
                          )}
                        >
                          v{ver.version} · {ver.format} ·{" "}
                          {new Date(ver.createdAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {report.isAiGenerated && (
                <div className="flex items-start gap-2.5 rounded-lg border-2 border-[#665AEF]/35 bg-[#665AEF]/10 p-3 text-xs text-[#e0dcff]">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#a594fd]" />
                  <span>
                    This report includes AI-assisted analysis sections. All
                    generated scores and imagery must be independently verified
                    by a human investigator.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 rounded-lg border-2 border-border/80 bg-background p-4 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Generated By</span>
                  <p className="mt-0.5 font-medium text-foreground">
                    {report.generatedByName} ({report.generatedByRole})
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Related Record</span>
                  <p className="mt-0.5 font-medium text-foreground">
                    {report.relatedRecordLabel ||
                      report.relatedCaseNumber ||
                      "System-wide"}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    Source Snapshot Timestamp
                  </span>
                  <p className="mt-0.5 font-medium text-foreground tabular-nums">
                    {formatReportTimestamp(
                      report.sourceDataTimestamp || report.createdAt
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    Integrity Hash (SHA-256)
                  </span>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-secondary-foreground">
                    {report.sha256Hash || "Pending archive verification"}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Date Filter</span>
                  <p className="mt-0.5 font-medium text-foreground">
                    {report.dateRange.from || report.dateRange.to
                      ? `${report.dateRange.from || "Start"} to ${
                          report.dateRange.to || "Present"
                        }`
                      : "All authorized dates"}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    Exports Recorded
                  </span>
                  <p className="mt-0.5 font-medium text-foreground tabular-nums">
                    {report.exportCount}
                  </p>
                </div>
              </div>

              <Separator />

              {report.sections.map((section) => {
                const src =
                  SOURCE_META[section.sourceKind] || SOURCE_META.verified_record;
                const SrcIcon = src.icon;
                return (
                  <section key={section.id} className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="font-heading text-sm font-semibold text-foreground">
                          {section.title}
                        </h3>
                        {typeof section.itemCount === "number" && (
                          <span className="rounded border border-border/70 bg-secondary/40 px-1.5 py-0 text-[10px] font-medium text-muted-foreground tabular-nums">
                            {section.itemCount}
                          </span>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className={`h-5 gap-1 rounded-md px-2 text-[10px] font-medium ${src.className}`}
                      >
                        <SrcIcon className="size-3" />
                        {src.label}
                      </Badge>
                    </div>
                    {section.summary && (
                      <p className="text-[13px] leading-relaxed text-secondary-foreground">
                        {section.summary}
                      </p>
                    )}
                    {section.rows && section.rows.length > 0 && (
                      <dl className="grid grid-cols-1 gap-2 rounded-lg border-2 border-border/60 bg-background p-3 text-xs sm:grid-cols-2">
                        {section.rows.map((r, i) => (
                          <div key={`${section.id}-kv-${i}`} className="min-w-0">
                            <dt className="text-muted-foreground">{r.label}</dt>
                            <dd className="mt-0.5 truncate font-medium text-foreground">
                              {r.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {section.table && section.table.columns.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border-2 border-border/60">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border/60 bg-background text-muted-foreground">
                            <tr>
                              {section.table.columns.map((c, ci) => (
                                <th
                                  key={ci}
                                  className="px-3 py-2 font-medium whitespace-nowrap"
                                >
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/40">
                            {section.table.rows.map((row, ri) => (
                              <tr key={ri}>
                                {row.map((cell, ci) => (
                                  <td
                                    key={ci}
                                    className="px-3 py-2 text-secondary-foreground"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                );
              })}

              {report.notes && (
                <section className="flex flex-col gap-1.5 rounded-lg border-2 border-border/80 bg-background p-3.5">
                  <h3 className="text-xs font-semibold text-foreground">
                    Investigator Notes
                  </h3>
                  <p className="text-[13px] leading-relaxed text-secondary-foreground">
                    {report.notes}
                  </p>
                </section>
              )}
            </div>
          )}
        </ScrollArea>

        <SheetFooter className="no-print flex-row flex-wrap items-center justify-between gap-2 border-t-2 border-border/60 bg-background px-6 py-3.5">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!report || isLoading}
              onClick={handlePrint}
              className="h-9 gap-1.5 rounded-lg border-2 text-xs cursor-pointer"
            >
              <Printer className="size-3.5" />
              Print
            </Button>
            {report?.canEdit && onRegenerate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={regenerating || isLoading}
                onClick={() => void handleRegenerateClick()}
                className="h-9 gap-1.5 rounded-lg border-2 text-xs cursor-pointer"
              >
                <RefreshCw
                  className={cn("size-3.5", regenerating && "animate-spin")}
                />
                New Version
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canDownload}
              onClick={() => report && onDownload(report, "CSV")}
              className="h-9 rounded-lg border-2 text-xs cursor-pointer"
            >
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canDownload}
              onClick={() => report && onDownload(report, "DOCX")}
              className="h-9 rounded-lg border-2 text-xs cursor-pointer"
            >
              DOCX
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!canDownload}
              onClick={() => report && onDownload(report, "PDF")}
              className="h-9 gap-1.5 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-4 text-xs font-medium text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
            >
              <Download data-icon="inline-start" className="size-3.5" />
              <span>PDF</span>
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
