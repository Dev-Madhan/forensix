"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Download, FolderInput, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Pagination,
  PaginationButton,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { cn } from "@/lib/utils";
import { buildPaginationPages } from "@/features/reports/metadata";
import { EvidenceHeader } from "./evidence-header";
import { EvidenceCategoryTabs } from "./evidence-category-tabs";
import {
  EvidenceToolbar,
  countActiveFilters,
  type EvidenceFilterState,
} from "./evidence-toolbar";
import { EvidenceGrid } from "./evidence-grid";
import { EvidenceList } from "./evidence-list";
import {
  EvidencePreviewPanel,
  type EvidenceUpdatePatch,
} from "./evidence-preview-panel";
import {
  EvidenceEmptyState,
  EvidenceErrorState,
  EvidenceGridSkeleton,
  EvidenceListSkeleton,
  EvidenceNoResultsState,
} from "./evidence-states";
import {
  notifyEvidenceTabs,
  useEvidenceRealtime,
} from "../hooks/use-evidence-realtime";
import {
  EVIDENCE_MOTION_DURATION,
  EVIDENCE_MOTION_EASE,
  EVIDENCE_PAGE_VARIANTS,
} from "../motion";
import type {
  EvidenceCaseOption,
  EvidenceCategoryCounts,
  EvidenceCategoryTab,
  EvidenceDetailItem,
  EvidenceListResponse,
  EvidenceRecordItem,
  EvidenceSortKey,
  EvidenceUploaderOption,
} from "../types";

const EvidenceUploadDialog = dynamic(
  () => import("./evidence-upload-dialog").then((m) => m.EvidenceUploadDialog),
  { ssr: false }
);

const EMPTY_FILTERS: EvidenceFilterState = {
  caseId: "ALL",
  status: "ALL",
  source: "ALL",
  uploadedBy: "ALL",
  tag: "ALL",
  dateRange: undefined,
};

const VIEW_PREF_KEY = "forensix:evidence:view-mode";

interface EvidenceWorkspaceClientProps {
  initialData: EvidenceListResponse;
  cases: EvidenceCaseOption[];
  uploaders: EvidenceUploaderOption[];
  initialError?: string | null;
}

export function EvidenceWorkspaceClient({
  initialData,
  cases,
  uploaders,
  initialError = null,
}: EvidenceWorkspaceClientProps) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();

  const [items, setItems] = React.useState<EvidenceRecordItem[]>(initialData.items);
  const [counts, setCounts] = React.useState<EvidenceCategoryCounts>(initialData.counts);
  const [availableTags, setAvailableTags] = React.useState<string[]>(initialData.availableTags);
  const [totalCount, setTotalCount] = React.useState(initialData.totalCount);
  const [page, setPage] = React.useState(initialData.page);
  const pageSize = initialData.pageSize;
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);

  const [activeCategory, setActiveCategory] = React.useState<EvidenceCategoryTab>("ALL");
  const [search, setSearch] = React.useState("");
  const [filters, setFilters] = React.useState<EvidenceFilterState>(EMPTY_FILTERS);
  const [sort, setSort] = React.useState<EvidenceSortKey>("newest");
  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<EvidenceDetailItem | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [checkedIds, setCheckedIds] = React.useState<Set<string>>(new Set());

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<EvidenceRecordItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [isDesktopSplit, setIsDesktopSplit] = React.useState(false);
  const [editRequest, setEditRequest] = React.useState<{ id: string; nonce: number } | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);
  const detailAbortRef = React.useRef<AbortController | null>(null);
  const selectedIdRef = React.useRef<string | null>(null);
  const firstRenderRef = React.useRef(true);
  const liveDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Sync preferred view mode + responsive desktop split flag after mount
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_PREF_KEY);
      if (saved === "grid" || saved === "list") {
        requestAnimationFrame(() => setViewMode(saved));
      }
    } catch {
      // ignore storage failure
    }
    const mq = window.matchMedia("(min-width: 1280px)");
    const updateSplit = () => setIsDesktopSplit(mq.matches);
    requestAnimationFrame(updateSplit);
    mq.addEventListener("change", updateSplit);
    return () => mq.removeEventListener("change", updateSplit);
  }, []);

  const handleViewModeChange = (mode: "grid" | "list") => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_PREF_KEY, mode);
    } catch {
      // ignore
    }
  };

  const fetchEvidence = React.useCallback(
    async (
      targetPage: number,
      override?: {
        category?: EvidenceCategoryTab;
        q?: string;
        filters?: EvidenceFilterState;
        sort?: EvidenceSortKey;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      const cat = override?.category ?? activeCategory;
      const qVal = (override?.q ?? search).trim();
      const f = override?.filters ?? filters;
      const sortVal = override?.sort ?? sort;

      try {
        const sp = new URLSearchParams({
          category: cat,
          sort: sortVal,
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        if (qVal) sp.set("q", qVal);
        if (f.caseId !== "ALL") sp.set("caseId", f.caseId);
        if (f.status !== "ALL") sp.set("status", f.status);
        if (f.source !== "ALL") sp.set("source", f.source);
        if (f.uploadedBy !== "ALL") sp.set("uploadedBy", f.uploadedBy);
        if (f.tag !== "ALL") sp.set("tag", f.tag);
        if (f.dateRange?.from) sp.set("from", f.dateRange.from.toISOString().slice(0, 10));
        if (f.dateRange?.to) sp.set("to", f.dateRange.to.toISOString().slice(0, 10));

        const res = await fetch(`/api/evidence?${sp.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Unable to refresh evidence records.");
        const data = (await res.json()) as EvidenceListResponse;
        setItems(data.items);
        setCounts(data.counts);
        setAvailableTags(data.availableTags);
        setTotalCount(data.totalCount);
        setPage(data.page);
        setError(null);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Failed to load evidence.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [activeCategory, filters, pageSize, search, sort]
  );

  const loadDetail = React.useCallback(async (id: string) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setSelectedId(id);
    setDetailLoading(true);

    try {
      const res = await fetch(`/api/evidence/${encodeURIComponent(id)}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (res.status === 404 || res.status === 403) {
        if (selectedIdRef.current === id) {
          setSelectedId(null);
          setDetail(null);
        }
        toast.error(
          res.status === 404
            ? "This evidence record is no longer available."
            : "You do not have permission to view this evidence record."
        );
        return;
      }
      if (!res.ok) throw new Error("Unable to load evidence details.");
      const data = (await res.json()) as { item: EvidenceDetailItem };
      if (!controller.signal.aborted && selectedIdRef.current === id) {
        setDetail(data.item);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        toast.error(err instanceof Error ? err.message : "Preview unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  }, []);

  // Debounced search fetch
  React.useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchEvidence(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [search, fetchEvidence]);

  // Real-time SSE sync
  const { status: connectionStatus } = useEvidenceRealtime({
    onEvidenceChanged: (ev) => {
      if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
      liveDebounceRef.current = setTimeout(() => {
        void fetchEvidence(page);
        if (selectedId && ev.evidenceId === selectedId) {
          if (ev.action === "deleted") {
            setSelectedId(null);
            setDetail(null);
          } else {
            void loadDetail(selectedId);
          }
        }
      }, 250);
    },
  });

  React.useEffect(() => {
    return () => {
      if (liveDebounceRef.current) clearTimeout(liveDebounceRef.current);
      abortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const handleCategoryChange = (next: EvidenceCategoryTab) => {
    setActiveCategory(next);
    setCheckedIds(new Set());
    void fetchEvidence(1, { category: next });
  };

  const handleApplyFilters = (next: EvidenceFilterState) => {
    setFilters(next);
    void fetchEvidence(1, { filters: next });
  };

  const handleResetFilters = () => {
    setSearch("");
    setFilters(EMPTY_FILTERS);
    void fetchEvidence(1, { q: "", filters: EMPTY_FILTERS });
  };

  const handleSortChange = (next: EvidenceSortKey) => {
    setSort(next);
    void fetchEvidence(1, { sort: next });
  };

  const handleDownload = (item: EvidenceRecordItem | EvidenceDetailItem) => {
    const a = document.createElement("a");
    a.href = item.downloadUrl;
    a.download = item.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleToggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = (checked: boolean) => {
    setCheckedIds(checked ? new Set(items.map((i) => i.id)) : new Set());
  };

  const handleBulkDownload = () => {
    const selected = items.filter((i) => checkedIds.has(i.id));
    for (const item of selected) handleDownload(item);
    if (selected.length > 0) {
      toast.success(`Started download for ${selected.length} file(s).`);
    }
  };

  const handleUpdateEvidence = React.useCallback(
    async (id: string, patch: EvidenceUpdatePatch) => {
      const res = await fetch(`/api/evidence/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        item?: EvidenceDetailItem;
      };
      if (!res.ok || !body.item) {
        throw new Error(body.error || "Failed to update evidence.");
      }
      const updated = body.item;
      if (selectedIdRef.current === id) {
        setDetail(updated);
      }
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                title: updated.title,
                description: updated.description,
                source: updated.source,
                status: updated.status,
                locationFound: updated.locationFound,
                caseId: updated.caseId,
                caseNumber: updated.caseNumber,
                caseTitle: updated.caseTitle,
                tags: updated.tags,
                verifiedBy: updated.verifiedBy,
                verifiedAt: updated.verifiedAt,
                updatedAt: updated.updatedAt,
              }
            : it
        )
      );
      notifyEvidenceTabs(id, "updated");
      void fetchEvidence(page);
    },
    [fetchEvidence, page]
  );

  const handleEditFromList = (item: EvidenceRecordItem) => {
    setEditRequest((prev) => ({ id: item.id, nonce: (prev?.nonce || 0) + 1 }));
    void loadDetail(item.id);
  };

  const handleArchiveFromList = async (item: EvidenceRecordItem) => {
    const nextStatus = item.status === "ARCHIVED" ? "PENDING" : "ARCHIVED";
    try {
      await handleUpdateEvidence(item.id, { status: nextStatus });
      toast.success(nextStatus === "ARCHIVED" ? "Evidence archived." : "Evidence restored.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update archive status.");
    }
  };

  const handleBulkMoveCase = async (targetCaseId: string) => {
    if (!targetCaseId) return;
    const targets = items.filter((i) => checkedIds.has(i.id));
    let moved = 0;
    for (const item of targets) {
      const res = await fetch(`/api/evidence/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId: targetCaseId }),
      });
      if (res.ok) moved += 1;
    }
    if (moved > 0) {
      toast.success(`Moved ${moved} file(s) to selected case.`);
    } else {
      toast.error("No files could be moved.");
    }
    setCheckedIds(new Set());
    notifyEvidenceTabs(undefined, "updated");
    await fetchEvidence(page);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/evidence/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Delete failed.");
      toast.success(`Removed ${deleteTarget.title}.`);
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setDetail(null);
      }
      setCheckedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      notifyEvidenceTabs(deleteTarget.id, "deleted");
      await fetchEvidence(items.length === 1 && page > 1 ? page - 1 : page);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const selectedIndex = selectedId ? items.findIndex((i) => i.id === selectedId) : -1;
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < items.length - 1;

  const hasFilters = Boolean(search.trim() || countActiveFilters(filters) > 0 || activeCategory !== "ALL");
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const pages = buildPaginationPages(page, totalPages);
  const startIdx = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(totalCount, page * pageSize);

  return (
    <motion.div
      variants={EVIDENCE_PAGE_VARIANTS}
      initial={reducedMotion ? false : "hidden"}
      animate="visible"
      className="flex min-h-[calc(100vh-4rem)] w-full min-w-0 flex-1"
    >
      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:p-6 lg:p-8">
        <EvidenceHeader
          onUploadClick={() => setUploadOpen(true)}
          connectionStatus={connectionStatus}
        />

        <EvidenceCategoryTabs
          activeCategory={activeCategory}
          counts={counts}
          onChange={handleCategoryChange}
        />

        <EvidenceToolbar
          search={search}
          onSearchChange={setSearch}
          filters={filters}
          onApplyFilters={handleApplyFilters}
          onResetFilters={handleResetFilters}
          sort={sort}
          onSortChange={handleSortChange}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          cases={cases}
          uploaders={uploaders}
          availableTags={availableTags}
        />

        {/* Multi-selection contextual action bar */}
        <AnimatePresence>
          {checkedIds.size > 0 && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EVIDENCE_MOTION_EASE.framer }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-[#665AEF]/40 bg-[#665AEF]/[0.08] px-3.5 py-2 text-xs"
            >
              <span className="font-medium text-foreground tabular-nums">
                {checkedIds.size} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleBulkDownload}
                  className="h-8 gap-1.5 rounded-lg border-2 border-border/80 bg-background text-xs cursor-pointer"
                >
                  <Download className="size-3.5" />
                  Download
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 rounded-lg border-2 border-zinc-700 bg-zinc-900 text-xs text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                      />
                    }
                  >
                    <FolderInput className="size-3.5 text-zinc-400" />
                    Move to case
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={6}
                    className="w-60 rounded-[10px] border-2 border-zinc-800 bg-[#141418]/98 p-1 text-zinc-100 shadow-xl backdrop-blur-xl"
                  >
                    {cases.map((c) => (
                      <DropdownMenuItem
                        key={c.id}
                        onClick={() => void handleBulkMoveCase(c.id)}
                        className="flex cursor-pointer flex-col items-start gap-0.5 rounded-[6px] px-2.5 py-2 text-xs hover:bg-zinc-800/80"
                      >
                        <span className="font-medium text-zinc-100">{c.caseNumber}</span>
                        <span className="w-full truncate text-[11px] text-zinc-500">
                          {c.title}
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {items.some((i) => checkedIds.has(i.id) && i.canDelete) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const first = items.find((i) => checkedIds.has(i.id) && i.canDelete);
                      if (first) setDeleteTarget(first);
                    }}
                    className="h-8 gap-1.5 rounded-lg border-2 border-rose-500/40 bg-transparent text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setCheckedIds(new Set())}
                  className="inline-flex h-8 items-center gap-1 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                  Clear
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <EvidenceErrorState message={error} onRetry={() => void fetchEvidence(page)} />
        )}

        {/* Content Surface (Grid / List Crossfade) */}
        <AnimatePresence mode="wait">
          {loading && items.length === 0 ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {viewMode === "grid" ? <EvidenceGridSkeleton /> : <EvidenceListSkeleton />}
            </motion.div>
          ) : items.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              {hasFilters ? (
                <EvidenceNoResultsState onClearFilters={() => {
                  setActiveCategory("ALL");
                  handleResetFilters();
                }} />
              ) : (
                <EvidenceEmptyState onUploadClick={() => setUploadOpen(true)} />
              )}
            </motion.div>
          ) : (
            <motion.div
              key={viewMode}
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: loading ? 0.65 : 1 }}
              exit={reducedMotion ? undefined : { opacity: 0 }}
              transition={{
                duration: EVIDENCE_MOTION_DURATION.viewSwitch,
                ease: EVIDENCE_MOTION_EASE.framer,
              }}
              className="min-w-0"
            >
              {viewMode === "grid" ? (
                <EvidenceGrid
                  items={items}
                  selectedId={selectedId}
                  checkedIds={checkedIds}
                  inspectorOpen={Boolean(selectedId && isDesktopSplit)}
                  onSelect={(item) => void loadDetail(item.id)}
                  onEdit={handleEditFromList}
                  onArchive={(item) => void handleArchiveFromList(item)}
                  onToggleCheck={handleToggleCheck}
                  onDownload={handleDownload}
                  onOpenCase={(cn) => router.push(`/case-details/${cn}`)}
                  onDelete={(item) => setDeleteTarget(item)}
                />
              ) : (
                <EvidenceList
                  items={items}
                  selectedId={selectedId}
                  checkedIds={checkedIds}
                  onSelect={(item) => void loadDetail(item.id)}
                  onEdit={handleEditFromList}
                  onArchive={(item) => void handleArchiveFromList(item)}
                  onToggleCheck={handleToggleCheck}
                  onToggleAll={handleToggleAll}
                  onDownload={handleDownload}
                  onOpenCase={(cn) => router.push(`/case-details/${cn}`)}
                  onDelete={(item) => setDeleteTarget(item)}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Pagination Footer matching Reports & Cases */}
        {totalCount > 0 && (
          <div className="mt-auto flex flex-col gap-3 border-t border-border/50 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground tabular-nums sm:text-[13px]">
              Showing {startIdx} to {endIdx} of {totalCount.toLocaleString()} evidence files
            </p>
            <Pagination className="justify-start sm:justify-end">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    disabled={loading || page <= 1}
                    onClick={() => void fetchEvidence(page - 1)}
                    className="size-8 rounded-lg border-2 border-border/80 bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground disabled:opacity-40"
                  />
                </PaginationItem>
                {pages.map((entry, idx) =>
                  entry === "ellipsis" ? (
                    <PaginationItem key={`el-${idx}`}>
                      <PaginationEllipsis className="text-muted-foreground" />
                    </PaginationItem>
                  ) : (
                    <PaginationItem key={entry}>
                      <PaginationButton
                        isActive={entry === page}
                        disabled={loading}
                        onClick={() => void fetchEvidence(entry)}
                        className={cn(
                          "size-8 rounded-lg text-xs font-medium tabular-nums",
                          entry === page
                            ? "border-2 border-[#665AEF] bg-[#665AEF] text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF]"
                            : "border-2 border-border/80 bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                        )}
                      >
                        {entry}
                      </PaginationButton>
                    </PaginationItem>
                  )
                )}
                <PaginationItem>
                  <PaginationNext
                    disabled={loading || page >= totalPages}
                    onClick={() => void fetchEvidence(page + 1)}
                    className="size-8 rounded-lg border-2 border-border/80 bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground disabled:opacity-40"
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        )}
      </div>

      {/* Desktop Split-View Right Inspector (xl+) — only shown when an item is selected */}
      <AnimatePresence>
        {selectedId && isDesktopSplit && (
          <motion.aside
            initial={reducedMotion ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, x: 24 }}
            transition={{
              duration: EVIDENCE_MOTION_DURATION.inspector,
              ease: EVIDENCE_MOTION_EASE.framer,
            }}
            className="sticky top-16 h-[calc(100vh-4rem)] w-[372px] shrink-0 overflow-hidden border-l border-border/70 xl:w-[392px]"
          >
            <EvidencePreviewPanel
              item={detail}
              loading={detailLoading}
              cases={cases}
              editRequest={editRequest}
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={() => hasPrev && void loadDetail(items[selectedIndex - 1].id)}
              onNext={() => hasNext && void loadDetail(items[selectedIndex + 1].id)}
              onClose={() => {
                setSelectedId(null);
                setDetail(null);
              }}
              onDownload={handleDownload}
              onDelete={(it) => setDeleteTarget(it)}
              onUpdateEvidence={handleUpdateEvidence}
            />
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile / Tablet Overlay Inspector Sheet */}
      {!isDesktopSplit && (
        <Sheet
          open={Boolean(selectedId)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedId(null);
              setDetail(null);
            }
          }}
        >
          <SheetContent
            side="right"
            showCloseButton={false}
            className="w-full max-w-[440px] border-l-2 border-border bg-[#0F0F13] p-0"
          >
            <SheetTitle className="sr-only">
              {detail?.title || "Evidence Inspector"}
            </SheetTitle>
            <EvidencePreviewPanel
              item={detail}
              loading={detailLoading}
              cases={cases}
              editRequest={editRequest}
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={() => hasPrev && void loadDetail(items[selectedIndex - 1].id)}
              onNext={() => hasNext && void loadDetail(items[selectedIndex + 1].id)}
              onClose={() => {
                setSelectedId(null);
                setDetail(null);
              }}
              onDownload={handleDownload}
              onDelete={(it) => setDeleteTarget(it)}
              onUpdateEvidence={handleUpdateEvidence}
            />
          </SheetContent>
        </Sheet>
      )}

      {/* Upload Evidence Dialog */}
      {uploadOpen && (
        <EvidenceUploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          cases={cases}
          onUploaded={(newItem) => {
            notifyEvidenceTabs(newItem?.id, "uploaded");
            void fetchEvidence(1);
          }}
        />
      )}

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent className="border-2 border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete evidence file?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove{" "}
              <span className="font-medium text-foreground">
                &ldquo;{deleteTarget?.title}&rdquo;
              </span>{" "}
              and its stored file from the vault. The linked case record remains
              intact and this action is recorded in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleting}
              className="rounded-lg border-2 border-border/80"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={() => void confirmDelete()}
              className="rounded-lg border-2 border-rose-600 bg-rose-600 text-white hover:border-rose-700 hover:bg-rose-700"
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
}
