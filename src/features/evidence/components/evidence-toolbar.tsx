"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_SORT_OPTIONS,
  EVIDENCE_SOURCES,
  EVIDENCE_SOURCE_LABELS,
  EVIDENCE_STATUSES,
  EVIDENCE_STATUS_LABELS,
  type EvidenceCaseOption,
  type EvidenceSortKey,
  type EvidenceUploaderOption,
} from "../types";
import {
  EVIDENCE_LABEL_CLASS,
  EvidenceDateRangeField,
  EvidenceSearchableCombobox,
  EvidenceSelect,
  type ControlOption,
} from "./evidence-form-controls";

export interface EvidenceFilterState {
  caseId: string;
  status: string;
  source: string;
  uploadedBy: string;
  tag: string;
  dateRange: DateRange | undefined;
}

interface EvidenceToolbarProps {
  search: string;
  onSearchChange: (q: string) => void;
  filters: EvidenceFilterState;
  onApplyFilters: (next: EvidenceFilterState) => void;
  onResetFilters: () => void;
  sort: EvidenceSortKey;
  onSortChange: (sort: EvidenceSortKey) => void;
  viewMode: "grid" | "list";
  onViewModeChange: (mode: "grid" | "list") => void;
  cases: EvidenceCaseOption[];
  uploaders: EvidenceUploaderOption[];
  availableTags: string[];
}

const HOVER_SPRING = { type: "spring", bounce: 0.3, duration: 0.4 } as const;

const EMPTY_FILTER_STATE: EvidenceFilterState = {
  caseId: "ALL",
  status: "ALL",
  source: "ALL",
  uploadedBy: "ALL",
  tag: "ALL",
  dateRange: undefined,
};

export function countActiveFilters(f: EvidenceFilterState): number {
  let count = 0;
  if (f.caseId !== "ALL") count += 1;
  if (f.status !== "ALL") count += 1;
  if (f.source !== "ALL") count += 1;
  if (f.uploadedBy !== "ALL") count += 1;
  if (f.tag !== "ALL") count += 1;
  if (f.dateRange?.from) count += 1;
  return count;
}

interface FilterBodyProps {
  draft: EvidenceFilterState;
  setDraft: React.Dispatch<React.SetStateAction<EvidenceFilterState>>;
  caseOptions: ControlOption[];
  statusOptions: ControlOption[];
  sourceOptions: ControlOption[];
  uploaderOptions: ControlOption[];
  tagOptions: ControlOption[];
  hasTags: boolean;
  onResetDraft: () => void;
  onCancel: () => void;
  onApply: () => void;
}

function FilterEvidenceBody({
  draft,
  setDraft,
  caseOptions,
  statusOptions,
  sourceOptions,
  uploaderOptions,
  tagOptions,
  hasTags,
  onResetDraft,
  onCancel,
  onApply,
}: FilterBodyProps) {
  const draftCount = countActiveFilters(draft);

  return (
    <div className="flex flex-col">
      {/* Header: Title + Reset all (no decorative icon) */}
      <div className="flex items-center justify-between border-b-2 border-zinc-800/80 px-5 py-4">
        <h2 className="font-heading text-[16px] leading-none font-semibold tracking-tight text-zinc-100">
          Filter Evidence
        </h2>
        <button
          type="button"
          disabled={draftCount === 0}
          onClick={onResetDraft}
          className={cn(
            "text-[13px] font-medium transition-colors duration-150",
            draftCount > 0
              ? "text-[#a594fd] hover:text-[#c4b8ff] cursor-pointer"
              : "text-zinc-600 cursor-not-allowed"
          )}
        >
          Reset all
        </button>
      </div>

      {/* Form Grid: uniform 40px dark controls */}
      <div className="flex flex-col gap-4 p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="flt-case" className={EVIDENCE_LABEL_CLASS}>
              Case
            </label>
            <EvidenceSearchableCombobox
              id="flt-case"
              value={draft.caseId}
              onValueChange={(v) => setDraft((d) => ({ ...d, caseId: v }))}
              options={caseOptions}
              placeholder="All Cases"
              searchPlaceholder="Search case ID or title..."
              emptyText="No matching cases."
              ariaLabel="Filter by case"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="flt-status" className={EVIDENCE_LABEL_CLASS}>
              Status
            </label>
            <EvidenceSelect
              id="flt-status"
              value={draft.status}
              onValueChange={(v) => setDraft((d) => ({ ...d, status: v }))}
              options={statusOptions}
              ariaLabel="Filter by status"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="flt-source" className={EVIDENCE_LABEL_CLASS}>
              Source
            </label>
            <EvidenceSelect
              id="flt-source"
              value={draft.source}
              onValueChange={(v) => setDraft((d) => ({ ...d, source: v }))}
              options={sourceOptions}
              ariaLabel="Filter by source"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="flt-uploader" className={EVIDENCE_LABEL_CLASS}>
              Uploaded By
            </label>
            <EvidenceSearchableCombobox
              id="flt-uploader"
              value={draft.uploadedBy}
              onValueChange={(v) => setDraft((d) => ({ ...d, uploadedBy: v }))}
              options={uploaderOptions}
              placeholder="Anyone"
              searchPlaceholder="Search user name or role..."
              emptyText="No matching users."
              ariaLabel="Filter by uploader"
            />
          </div>
        </div>

        {hasTags && (
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="flt-tag" className={EVIDENCE_LABEL_CLASS}>
              Tag
            </label>
            <EvidenceSelect
              id="flt-tag"
              value={draft.tag}
              onValueChange={(v) => setDraft((d) => ({ ...d, tag: v }))}
              options={tagOptions}
              ariaLabel="Filter by tag"
            />
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="flt-date" className={EVIDENCE_LABEL_CLASS}>
            Date Uploaded
          </label>
          <EvidenceDateRangeField
            id="flt-date"
            value={draft.dateRange}
            onChange={(next) => setDraft((d) => ({ ...d, dateRange: next }))}
          />
        </div>
      </div>

      {/* Simplified Footer: Cancel + Apply Filters (redundant Clear removed) */}
      <div className="flex items-center justify-end gap-2.5 border-t-2 border-zinc-800/80 bg-[#0F0F13] px-5 py-3.5 rounded-b-[14px]">
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          className="h-9 rounded-[8px] border-2 border-zinc-800 bg-transparent px-4 text-[13.5px] font-medium text-zinc-300 transition-colors hover:bg-zinc-800/70 hover:text-zinc-100 cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={onApply}
          className="h-9 rounded-[8px] border-2 border-[#665AEF] bg-[#665AEF] px-4 text-[13.5px] font-medium text-white shadow-sm shadow-[#665AEF]/25 transition-colors hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
        >
          Apply Filters
        </Button>
      </div>
    </div>
  );
}

export function EvidenceToolbar({
  search,
  onSearchChange,
  filters,
  onApplyFilters,
  onResetFilters,
  sort,
  onSortChange,
  viewMode,
  onViewModeChange,
  cases,
  uploaders,
  availableTags,
}: EvidenceToolbarProps) {
  const reducedMotion = useReducedMotion();
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<EvidenceFilterState>(filters);
  const [sortOpen, setSortOpen] = React.useState(false);
  const [hoveredSort, setHoveredSort] = React.useState<string | null>(null);
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    requestAnimationFrame(update);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const activeFilterCount = countActiveFilters(filters);
  const sortLabel =
    EVIDENCE_SORT_OPTIONS.find((o) => o.value === sort)?.label || "Recently uploaded";

  const caseOptions = React.useMemo<ControlOption[]>(
    () => [
      { value: "ALL", label: "All Cases" },
      ...cases.map((c) => ({
        value: c.id,
        label: c.caseNumber,
        subtitle: c.title,
      })),
    ],
    [cases]
  );

  const statusOptions = React.useMemo<ControlOption[]>(
    () => [
      { value: "ALL", label: "All Statuses" },
      ...EVIDENCE_STATUSES.map((s) => ({
        value: s,
        label: EVIDENCE_STATUS_LABELS[s],
      })),
    ],
    []
  );

  const sourceOptions = React.useMemo<ControlOption[]>(
    () => [
      { value: "ALL", label: "All Sources" },
      ...EVIDENCE_SOURCES.map((s) => ({
        value: s,
        label: EVIDENCE_SOURCE_LABELS[s],
      })),
    ],
    []
  );

  const uploaderOptions = React.useMemo<ControlOption[]>(
    () => [
      { value: "ALL", label: "Anyone" },
      ...uploaders.map((u) => ({
        value: u.id,
        label: u.name,
        subtitle: u.role.charAt(0) + u.role.slice(1).toLowerCase(),
      })),
    ],
    [uploaders]
  );

  const tagOptions = React.useMemo<ControlOption[]>(
    () => [
      { value: "ALL", label: "All Tags" },
      ...availableTags.map((t) => ({ value: t, label: t })),
    ],
    [availableTags]
  );

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) setDraft(filters);
    setFilterOpen(nextOpen);
  };

  const applyDraft = () => {
    onApplyFilters(draft);
    setFilterOpen(false);
  };

  const cancelDraft = () => {
    setDraft(filters);
    setFilterOpen(false);
  };

  const resetDraft = () => {
    setDraft(EMPTY_FILTER_STATE);
  };

  const filterBody = (
    <FilterEvidenceBody
      draft={draft}
      setDraft={setDraft}
      caseOptions={caseOptions}
      statusOptions={statusOptions}
      sourceOptions={sourceOptions}
      uploaderOptions={uploaderOptions}
      tagOptions={tagOptions}
      hasTags={availableTags.length > 0}
      onResetDraft={resetDraft}
      onCancel={cancelDraft}
      onApply={applyDraft}
    />
  );

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {/* Search input matching Cases & Reports styling */}
      <div className="relative min-w-0 flex-1 sm:max-w-md lg:max-w-lg">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search evidence by name, case ID, description, or tag..."
          aria-label="Search evidence"
          className="h-9 rounded-lg border-2 border-border/80 bg-background pr-8 pl-9 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Desktop Popover / Mobile Dialog Filter Evidence */}
        {isMobile ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenChange(true)}
              className={cn(
                "h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-muted/50 cursor-pointer",
                activeFilterCount > 0 && "border-[#665AEF]/60 text-[#c4b8ff]"
              )}
            >
              <SlidersHorizontal className="size-3.5 text-muted-foreground" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full bg-[#665AEF] text-[10px] font-semibold text-white tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </Button>
            <Dialog open={filterOpen} onOpenChange={handleOpenChange}>
              <DialogContent
                showCloseButton={false}
                className="w-[calc(100vw-32px)] max-w-[440px] gap-0 overflow-hidden rounded-[14px] border-2 border-zinc-800 bg-[#121215] p-0 shadow-2xl ring-0"
              >
                <DialogTitle className="sr-only">Filter Evidence</DialogTitle>
                {filterBody}
              </DialogContent>
            </Dialog>
          </>
        ) : (
          <Popover open={filterOpen} onOpenChange={handleOpenChange}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-muted/50 cursor-pointer",
                    activeFilterCount > 0 && "border-[#665AEF]/60 text-[#c4b8ff]"
                  )}
                />
              }
            >
              <SlidersHorizontal className="size-3.5 text-muted-foreground" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full bg-[#665AEF] text-[10px] font-semibold text-white tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={8}
              collisionPadding={12}
              className="w-[440px] max-w-[calc(100vw-32px)] gap-0 overflow-hidden rounded-[14px] border-2 border-zinc-800 bg-[#121215]/98 p-0 text-zinc-100 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-0 backdrop-blur-xl"
            >
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, scale: 0.98, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                {filterBody}
              </motion.div>
            </PopoverContent>
          </Popover>
        )}

        {/* Animated Sort Dropdown */}
        <DropdownMenu open={sortOpen} onOpenChange={setSortOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Sort evidence"
                className="h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-muted/50 cursor-pointer"
              />
            }
          >
            <ArrowUpDown className="size-3.5 text-muted-foreground" />
            <span className="hidden sm:inline">{sortLabel}</span>
            <ChevronDown
              className={cn(
                "size-3.5 text-muted-foreground transition-transform duration-150",
                sortOpen && "rotate-180"
              )}
            />
          </DropdownMenuTrigger>
          <AnimatePresence>
            {sortOpen && (
              <DropdownMenuContent
                align="end"
                sideOffset={8}
                className="w-48 overflow-hidden rounded-[10px] border-2 border-zinc-800 bg-[#141418]/98 p-1 text-zinc-100 shadow-xl backdrop-blur-xl"
              >
                <DropdownMenuGroup
                  className="space-y-0.5"
                  onPointerLeave={() => setHoveredSort(null)}
                >
                  {EVIDENCE_SORT_OPTIONS.map((opt) => {
                    const isSelected = sort === opt.value;
                    return (
                      <DropdownMenuItem
                        key={opt.value}
                        onPointerEnter={() => setHoveredSort(opt.value)}
                        onClick={() => {
                          onSortChange(opt.value);
                          setSortOpen(false);
                        }}
                        className="relative z-0 flex min-h-[34px] cursor-pointer items-center justify-between gap-2 rounded-[6px] bg-transparent! px-2.5 py-1.5 text-[13px] font-medium hover:text-zinc-50 focus:text-zinc-50"
                      >
                        {hoveredSort === opt.value && (
                          <motion.div
                            layoutId="evidence-sort-hover"
                            className="absolute inset-0 z-[-1] rounded-[6px] bg-zinc-800/80"
                            transition={HOVER_SPRING}
                          />
                        )}
                        <span
                          className={cn(isSelected && "font-semibold text-[#c4b8ff]")}
                        >
                          {opt.label}
                        </span>
                        {isSelected && (
                          <Check className="size-3.5 shrink-0 text-[#a594fd]" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            )}
          </AnimatePresence>
        </DropdownMenu>

        {/* Compact Segmented Grid / List View Switcher */}
        <div
          role="group"
          aria-label="Evidence view mode"
          className="inline-flex h-9 items-center rounded-lg border-2 border-border/80 bg-background p-0.5"
        >
          <button
            type="button"
            aria-label="Grid view"
            aria-pressed={viewMode === "grid"}
            onClick={() => onViewModeChange("grid")}
            className={cn(
              "inline-flex h-7 items-center justify-center rounded-md px-2 transition-colors duration-150 cursor-pointer",
              viewMode === "grid"
                ? "bg-[#665AEF] text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="List view"
            aria-pressed={viewMode === "list"}
            onClick={() => onViewModeChange("list")}
            className={cn(
              "inline-flex h-7 items-center justify-center rounded-md px-2 transition-colors duration-150 cursor-pointer",
              viewMode === "list"
                ? "bg-[#665AEF] text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <List className="size-3.5" />
          </button>
        </div>

        {(activeFilterCount > 0 || search.trim()) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onResetFilters}
            className="h-9 gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}
