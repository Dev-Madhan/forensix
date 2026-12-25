"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  Search,
  X,
  ArrowUpDown,
  CalendarIcon,
  ChevronDown,
  Check,
} from "lucide-react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { ReportsHeader } from "./reports-header";
import { RecentReportsTable } from "./recent-reports-table";
import { ReportsErrorState } from "./reports-states";
import {
  notifyReportTabs,
  useReportsRealtime,
} from "../hooks/use-reports-realtime";
import {
  CLASSIFICATION_SHORT_LABEL,
  REPORT_STATUSES,
  REPORT_STATUS_LABEL,
  REPORT_TYPES,
  REPORT_TYPE_FULL_LABEL,
  getPermittedClassifications,
  type ForensicReportFormat,
  type ReportDetailItem,
  type ReportListItem,
} from "../metadata";

const GenerateReportDialog = dynamic(
  () => import("./generate-report-dialog").then((m) => m.GenerateReportDialog),
  { ssr: false }
);

const ReportPreviewSheet = dynamic(
  () => import("./report-preview-sheet").then((m) => m.ReportPreviewSheet),
  { ssr: false }
);

const HOVER_SPRING = { type: "spring", bounce: 0.3, duration: 0.4 } as const;

function AnimatedFilterDropdown({
  label,
  value,
  options,
  onChange,
  layoutId,
  className,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  layoutId: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [hovered, setHovered] = React.useState<string | null>(null);
  const selectedLabel =
    options.find((o) => o.value === value)?.label || options[0]?.label;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            aria-label={label}
            className={cn(
              "h-9 w-full justify-between rounded-lg border-2 border-border/80 bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-muted/50 cursor-pointer",
              className
            )}
          />
        }
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180"
          )}
        />
      </DropdownMenuTrigger>
      <AnimatePresence>
        {open && (
          <DropdownMenuContent
            align="start"
            sideOffset={8}
            className="min-w-[180px] overflow-hidden rounded-xl border-2 border-border bg-card/95 p-1 text-foreground shadow-xl backdrop-blur-xl"
          >
            <DropdownMenuGroup
              className="space-y-0.5"
              onPointerLeave={() => setHovered(null)}
            >
              {options.map((opt) => {
                const isSelected = value === opt.value;
                return (
                  <DropdownMenuItem
                    key={opt.value}
                    onPointerEnter={() => setHovered(opt.value)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className="relative z-0 group flex cursor-pointer items-center justify-between gap-2 rounded-md bg-transparent! px-2.5 py-1.5 text-xs font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                  >
                    {hovered === opt.value && (
                      <motion.div
                        layoutId={layoutId}
                        className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                        transition={HOVER_SPRING}
                      />
                    )}
                    <span
                      className={cn(
                        "truncate",
                        isSelected && "font-semibold text-[#a594fd]"
                      )}
                    >
                      {opt.label}
                    </span>
                    {isSelected && (
                      <Check className="size-3.5 shrink-0 text-[#665AEF]" />
                    )}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        )}
      </AnimatePresence>
    </DropdownMenu>
  );
}

interface AllReportsClientProps {
  initialReports: ReportListItem[];
  initialTotalCount: number;
  initialPage: number;
  pageSize: number;
  authors: Array<{ id: string; name: string; role: string }>;
  userRole?: string;
  initialError?: string | null;
}

export function AllReportsClient({
  initialReports,
  initialTotalCount,
  initialPage,
  pageSize,
  authors,
  userRole = "INVESTIGATOR",
  initialError = null,
}: AllReportsClientProps) {
  const [reports, setReports] = React.useState(initialReports);
  const [totalCount, setTotalCount] = React.useState(initialTotalCount);
  const [page, setPage] = React.useState(initialPage);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);
  const [sourceUpdatedToken, setSourceUpdatedToken] = React.useState(0);

  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [classFilter, setClassFilter] = React.useState("ALL");
  const [authorFilter, setAuthorFilter] = React.useState("ALL");
  const [dateRange, setDateRange] = React.useState<DateRange | undefined>(undefined);
  const [sort, setSort] = React.useState<"date" | "updated" | "title">("date");
  const [order, setOrder] = React.useState<"desc" | "asc">("desc");

  const [generateOpen, setGenerateOpen] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewReport, setPreviewReport] = React.useState<ReportDetailItem | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);
  const isFirstRender = React.useRef(true);
  const liveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const permittedClassifications = React.useMemo(
    () => getPermittedClassifications(userRole),
    [userRole]
  );

  const fetchFiltered = React.useCallback(
    async (targetPage: number, overrideQuery?: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      try {
        const sp = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
          sort,
          order,
        });
        const qVal = (overrideQuery ?? search).trim();
        if (qVal) sp.set("q", qVal);
        if (typeFilter !== "ALL") sp.set("type", typeFilter);
        if (statusFilter !== "ALL") sp.set("status", statusFilter);
        if (classFilter !== "ALL") sp.set("classification", classFilter);
        if (authorFilter !== "ALL") sp.set("authorId", authorFilter);
        if (dateRange?.from) sp.set("from", dateRange.from.toISOString().slice(0, 10));
        if (dateRange?.to) sp.set("to", dateRange.to.toISOString().slice(0, 10));

        const res = await fetch(`/api/reports?${sp.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Unable to load filtered reports.");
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
          setError(err instanceof Error ? err.message : "Failed to load reports.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [authorFilter, classFilter, dateRange, order, pageSize, search, sort, statusFilter, typeFilter]
  );

  const { status: connectionStatus } = useReportsRealtime({
    onReportEvent: () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      liveTimerRef.current = setTimeout(() => {
        void fetchFiltered(page);
      }, 250);
    },
    onSourceUpdated: () => {
      setSourceUpdatedToken((t) => t + 1);
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      liveTimerRef.current = setTimeout(() => {
        void fetchFiltered(page);
      }, 300);
    },
  });

  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchFiltered(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [
    search,
    typeFilter,
    statusFilter,
    classFilter,
    authorFilter,
    dateRange,
    sort,
    order,
    fetchFiltered,
  ]);

  React.useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const hasActiveFilters = Boolean(
    search.trim() ||
      typeFilter !== "ALL" ||
      statusFilter !== "ALL" ||
      classFilter !== "ALL" ||
      authorFilter !== "ALL" ||
      dateRange?.from
  );

  const clearFilters = () => {
    setSearch("");
    setTypeFilter("ALL");
    setStatusFilter("ALL");
    setClassFilter("ALL");
    setAuthorFilter("ALL");
    setDateRange(undefined);
    setSort("date");
    setOrder("desc");
  };

  const loadPreviewById = async (reportId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewReport(null);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Preview unavailable.");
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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed.");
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
      if (!res.ok) throw new Error(body.error || "Action failed.");
      toast.success(
        action === "regenerate"
          ? `Created new version ${item.reportNumber} v${
              body.report?.version ?? item.version + 1
            }.`
          : `Report ${item.reportNumber} updated.`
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
      await fetchFiltered(action === "regenerate" ? 1 : page);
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
      if (!res.ok) throw new Error(body.error || "Delete failed.");
      toast.success(`Deleted ${item.reportNumber} v${item.version}.`);
      notifyReportTabs({
        type: "REPORT_DELETED",
        reportId: item.id,
        reportNumber: item.reportNumber,
      });
      await fetchFiltered(reports.length === 1 && page > 1 ? page - 1 : page);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <Link
          href="/dashboard/reports"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Reports overview
        </Link>
        <ReportsHeader
          title="All Reports"
          description="Search, filter, sort, preview, and export all authorized forensic reports."
          onGenerateClick={() => setGenerateOpen(true)}
          connectionStatus={connectionStatus}
        />
      </div>

      <div className="flex flex-col gap-3 rounded-xl border-2 border-border/70 bg-card/75 p-3.5 sm:p-4 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Report ID, title, or case..."
            aria-label="Search reports"
            className="h-9 rounded-lg border-2 border-border/80 bg-background pl-9 text-xs"
          />
        </div>

        <AnimatedFilterDropdown
          label="Filter by report type"
          value={typeFilter}
          onChange={setTypeFilter}
          layoutId="all-reports-type-hover"
          className="lg:w-[175px]"
          options={[
            { value: "ALL", label: "All Types" },
            ...REPORT_TYPES.map((t) => ({
              value: t,
              label: REPORT_TYPE_FULL_LABEL[t],
            })),
          ]}
        />

        <AnimatedFilterDropdown
          label="Filter by status"
          value={statusFilter}
          onChange={setStatusFilter}
          layoutId="all-reports-status-hover"
          className="lg:w-[145px]"
          options={[
            { value: "ALL", label: "All Statuses" },
            ...REPORT_STATUSES.map((s) => ({
              value: s,
              label: REPORT_STATUS_LABEL[s],
            })),
          ]}
        />

        <AnimatedFilterDropdown
          label="Filter by confidentiality"
          value={classFilter}
          onChange={setClassFilter}
          layoutId="all-reports-class-hover"
          className="lg:w-[155px]"
          options={[
            { value: "ALL", label: "All Clearances" },
            ...permittedClassifications.map((c) => ({
              value: c,
              label: CLASSIFICATION_SHORT_LABEL[c],
            })),
          ]}
        />

        <AnimatedFilterDropdown
          label="Filter by author"
          value={authorFilter}
          onChange={setAuthorFilter}
          layoutId="all-reports-author-hover"
          className="lg:w-[155px]"
          options={[
            { value: "ALL", label: "All Authors" },
            ...authors.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />

        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                className="h-9 w-full justify-start gap-2 rounded-lg border-2 border-border/80 bg-background text-xs font-normal hover:border-border hover:bg-muted/50 lg:w-auto cursor-pointer"
              />
            }
          >
            <CalendarIcon className="size-3.5 text-muted-foreground" />
            <span>
              {dateRange?.from && dateRange?.to
                ? `${format(dateRange.from, "MMM d")} – ${format(
                    dateRange.to,
                    "MMM d"
                  )}`
                : "Date range"}
            </span>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-auto rounded-xl border-2 border-border bg-card/95 p-2 shadow-xl backdrop-blur-xl"
          >
            <Calendar
              mode="range"
              selected={dateRange}
              onSelect={setDateRange}
              numberOfMonths={1}
              disabled={{ after: new Date() }}
            />
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (sort === "date") {
              setOrder((o) => (o === "desc" ? "asc" : "desc"));
            } else {
              setSort("date");
              setOrder("desc");
            }
          }}
          className="h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background text-xs text-muted-foreground hover:border-border hover:text-foreground cursor-pointer"
        >
          <ArrowUpDown className="size-3.5" />
          Date ({sort === "date" && order === "asc" ? "Oldest" : "Newest"})
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setSort("updated");
            setOrder("desc");
          }}
          className={cn(
            "h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background text-xs text-muted-foreground hover:border-border hover:text-foreground cursor-pointer",
            sort === "updated" && "border-[#665AEF]/60 text-[#c4b8ff]"
          )}
        >
          <ArrowUpDown className="size-3.5" />
          Updated
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (sort === "title") {
              setOrder((o) => (o === "asc" ? "desc" : "asc"));
            } else {
              setSort("title");
              setOrder("asc");
            }
          }}
          className="h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background text-xs text-muted-foreground hover:border-border hover:text-foreground cursor-pointer"
        >
          <ArrowUpDown className="size-3.5" />
          Title ({sort === "title" && order === "desc" ? "Z–A" : "A–Z"})
        </Button>

        {hasActiveFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            className="h-9 gap-1 rounded-lg border-2 border-transparent text-xs text-muted-foreground hover:border-border/60 hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
            Clear filters
          </Button>
        )}
      </div>

      {error && (
        <ReportsErrorState
          message={error}
          onRetry={() => void fetchFiltered(page)}
        />
      )}

      <RecentReportsTable
        title="Report Directory"
        description={`${totalCount.toLocaleString()} authorized report record(s) found.`}
        showViewAll={false}
        reports={reports}
        totalCount={totalCount}
        currentPage={page}
        pageSize={pageSize}
        isLoading={loading}
        hasActiveFilters={hasActiveFilters}
        onPageChange={(nextPage) => void fetchFiltered(nextPage)}
        onGenerateClick={() => setGenerateOpen(true)}
        onClearFilters={clearFilters}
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
          onCreated={(r) => {
            notifyReportTabs({
              type: "REPORT_CREATED",
              reportId: r.id,
              reportNumber: r.reportNumber,
              version: r.version,
            });
            void fetchFiltered(1);
          }}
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
