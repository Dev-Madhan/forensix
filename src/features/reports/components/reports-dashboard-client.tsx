"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportsHeader } from "./reports-header";
import { ReportStatsGrid } from "./report-stats-grid";
import { RecentReportsTable } from "./recent-reports-table";
import { ReportsErrorState } from "./reports-states";
import {
  notifyReportTabs,
  useReportsRealtime,
} from "../hooks/use-reports-realtime";
import type {
  ForensicReportFormat,
  ReportDetailItem,
  ReportListItem,
  ReportRangeKey,
  ReportsDashboardStats,
} from "../metadata";

const ReportsOverviewChart = dynamic(
  () => import("./reports-overview-chart").then((m) => m.ReportsOverviewChart),
  {
    ssr: false,
    loading: () => (
      <Card className="h-full rounded-xl border-2 border-border/70 bg-card/75 p-5 shadow-xs">
        <Skeleton className="mb-4 h-5 w-40" />
        <Skeleton className="h-[250px] w-full rounded-lg" />
      </Card>
    ),
  }
);

const ReportsByTypeChart = dynamic(
  () => import("./reports-by-type-chart").then((m) => m.ReportsByTypeChart),
  {
    ssr: false,
    loading: () => (
      <Card className="h-full rounded-xl border-2 border-border/70 bg-card/75 p-5 shadow-xs">
        <Skeleton className="mb-4 h-5 w-36" />
        <Skeleton className="h-[250px] w-full rounded-lg" />
      </Card>
    ),
  }
);

const GenerateReportDialog = dynamic(
  () => import("./generate-report-dialog").then((m) => m.GenerateReportDialog),
  { ssr: false }
);

const ReportPreviewSheet = dynamic(
  () => import("./report-preview-sheet").then((m) => m.ReportPreviewSheet),
  { ssr: false }
);

interface ReportsDashboardClientProps {
  initialStats: ReportsDashboardStats;
  initialReports: ReportListItem[];
  initialTotalCount: number;
  initialPage: number;
  pageSize: number;
  userRole?: string;
  initialError?: string | null;
}

export function ReportsDashboardClient({
  initialStats,
  initialReports,
  initialTotalCount,
  initialPage,
  pageSize,
  userRole = "INVESTIGATOR",
  initialError = null,
}: ReportsDashboardClientProps) {
  const [stats, setStats] = React.useState<ReportsDashboardStats>(initialStats);
  const [reports, setReports] = React.useState<ReportListItem[]>(initialReports);
  const [totalCount, setTotalCount] = React.useState(initialTotalCount);
  const [page, setPage] = React.useState(initialPage);
  const [error, setError] = React.useState<string | null>(initialError);

  const [range, setRange] = React.useState<ReportRangeKey>(initialStats.range);
  const [customRange, setCustomRange] = React.useState<DateRange | undefined>(undefined);
  const [statsLoading, setStatsLoading] = React.useState(false);
  const [tableLoading, setTableLoading] = React.useState(false);
  const [sourceUpdatedToken, setSourceUpdatedToken] = React.useState(0);

  const [generateOpen, setGenerateOpen] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewReport, setPreviewReport] = React.useState<ReportDetailItem | null>(null);

  const statsAbortRef = React.useRef<AbortController | null>(null);
  const listAbortRef = React.useRef<AbortController | null>(null);
  const refreshDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchStats = React.useCallback(
    async (targetRange: ReportRangeKey, custom?: DateRange) => {
      statsAbortRef.current?.abort();
      const controller = new AbortController();
      statsAbortRef.current = controller;
      setStatsLoading(true);
      try {
        const sp = new URLSearchParams({ range: targetRange });
        if (targetRange === "custom" && custom?.from && custom?.to) {
          sp.set("from", custom.from.toISOString().slice(0, 10));
          sp.set("to", custom.to.toISOString().slice(0, 10));
        }
        const res = await fetch(`/api/reports/stats?${sp.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Unable to refresh report statistics.");
        const next = (await res.json()) as ReportsDashboardStats;
        setStats(next);
        setError(null);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(
            err instanceof Error ? err.message : "Failed to load statistics."
          );
        }
      } finally {
        if (!controller.signal.aborted) setStatsLoading(false);
      }
    },
    []
  );

  const fetchList = React.useCallback(
    async (targetPage: number) => {
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      setTableLoading(true);
      try {
        const sp = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        const res = await fetch(`/api/reports?${sp.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Unable to refresh reports list.");
        const data = (await res.json()) as {
          items: ReportListItem[];
          totalCount: number;
          page: number;
        };
        setReports(data.items);
        setTotalCount(data.totalCount);
        setPage(data.page);
        setError(null);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(
            err instanceof Error ? err.message : "Failed to load reports."
          );
        }
      } finally {
        if (!controller.signal.aborted) setTableLoading(false);
      }
    },
    [pageSize]
  );

  const scheduleLiveRefresh = React.useCallback(
    (includeStats: boolean) => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
      refreshDebounceRef.current = setTimeout(() => {
        void fetchList(page);
        if (includeStats) void fetchStats(range, customRange);
      }, 250);
    },
    [customRange, fetchList, fetchStats, page, range]
  );

  const { status: connectionStatus } = useReportsRealtime({
    onReportEvent: () => {
      scheduleLiveRefresh(true);
    },
    onSourceUpdated: () => {
      setSourceUpdatedToken((t) => t + 1);
      scheduleLiveRefresh(false);
    },
  });

  React.useEffect(() => {
    return () => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
      statsAbortRef.current?.abort();
      listAbortRef.current?.abort();
    };
  }, []);

  const handleRangeChange = (nextRange: ReportRangeKey, custom?: DateRange) => {
    setRange(nextRange);
    if (custom) setCustomRange(custom);
    void fetchStats(nextRange, custom);
  };

  const loadPreviewById = async (reportId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewReport(null);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to load report preview.");
      const data = (await res.json()) as { report: ReportDetailItem };
      setPreviewReport(data.report);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Preview unavailable.");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async (
    item: ReportListItem | ReportDetailItem,
    format?: ForensicReportFormat
  ) => {
    const sp = new URLSearchParams();
    if (format) sp.set("format", format);
    const url = `/api/reports/${encodeURIComponent(item.id)}/download${
      sp.toString() ? `?${sp.toString()}` : ""
    }`;

    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Download failed.");
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const nameMatch = cd.match(/filename="([^"]+)"/);
      const filename =
        nameMatch?.[1] ||
        `${item.reportNumber}.${(format || item.format).toLowerCase()}`;
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      toast.success(`Downloaded ${filename}`);
      notifyReportTabs({
        type: "REPORT_EXPORTED",
        reportId: item.id,
        reportNumber: item.reportNumber,
      });
      void fetchStats(range, customRange);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to download report."
      );
    }
  };

  const handleMutate = async (
    item: ReportListItem | ReportDetailItem,
    action: "archive" | "restore" | "regenerate"
  ) => {
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        report?: ReportDetailItem;
      };
      if (!res.ok) {
        throw new Error(body.error || `Failed to ${action} report.`);
      }
      toast.success(
        action === "archive"
          ? `${item.reportNumber} archived.`
          : action === "restore"
          ? `${item.reportNumber} restored.`
          : `Created new version ${item.reportNumber} v${
              body.report?.version ?? item.version + 1
            }.`
      );
      notifyReportTabs({
        type:
          action === "archive"
            ? "REPORT_ARCHIVED"
            : action === "restore"
            ? "REPORT_RESTORED"
            : "REPORT_CREATED",
        reportId: body.report?.id || item.id,
        reportNumber: item.reportNumber,
        version: body.report?.version,
      });
      await Promise.all([
        fetchList(action === "regenerate" ? 1 : page),
        fetchStats(range, customRange),
      ]);
      if (action === "regenerate" && body.report && previewOpen) {
        await loadPreviewById(body.report.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    }
  };

  const handleDelete = async (item: ReportListItem) => {
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Failed to delete report.");
      toast.success(`Deleted report ${item.reportNumber} v${item.version}.`);
      notifyReportTabs({
        type: "REPORT_DELETED",
        reportId: item.id,
        reportNumber: item.reportNumber,
      });
      const nextPage = reports.length === 1 && page > 1 ? page - 1 : page;
      await Promise.all([fetchList(nextPage), fetchStats(range, customRange)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const handleCreated = async (report: ReportDetailItem) => {
    notifyReportTabs({
      type: "REPORT_CREATED",
      reportId: report.id,
      reportNumber: report.reportNumber,
      version: report.version,
    });
    await Promise.all([fetchList(1), fetchStats(range, customRange)]);
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <ReportsHeader
        onGenerateClick={() => setGenerateOpen(true)}
        connectionStatus={connectionStatus}
      />

      {error && (
        <ReportsErrorState
          message={error}
          onRetry={() => {
            void fetchStats(range, customRange);
            void fetchList(page);
          }}
        />
      )}

      <ReportStatsGrid stats={stats} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <ReportsOverviewChart
          data={stats.overviewSeries}
          range={range}
          description={stats.rangeDescription}
          isLoading={statsLoading}
          customRange={customRange}
          onRangeChange={handleRangeChange}
        />
        <ReportsByTypeChart
          data={stats.typeDistribution}
          isLoading={statsLoading}
        />
      </div>

      <RecentReportsTable
        reports={reports}
        totalCount={totalCount}
        currentPage={page}
        pageSize={pageSize}
        isLoading={tableLoading}
        onPageChange={(nextPage) => void fetchList(nextPage)}
        onGenerateClick={() => setGenerateOpen(true)}
        onView={(r) => void loadPreviewById(r.id)}
        onPreview={(r) => void loadPreviewById(r.id)}
        onDownload={(r, fmt) => void handleDownload(r, fmt)}
        onMutate={handleMutate}
        onDelete={handleDelete}
      />

      {generateOpen && (
        <GenerateReportDialog
          open={generateOpen}
          onOpenChange={setGenerateOpen}
          onCreated={(r) => void handleCreated(r)}
          userRole={userRole}
          sourceUpdatedToken={sourceUpdatedToken}
        />
      )}

      {previewOpen && (
        <ReportPreviewSheet
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          report={previewReport}
          isLoading={previewLoading}
          onDownload={(r, fmt) => void handleDownload(r, fmt)}
          onSelectVersion={(id) => void loadPreviewById(id)}
          onRegenerate={(r) => handleMutate(r, "regenerate")}
        />
      )}
    </div>
  );
}
