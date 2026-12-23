"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  Search,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Clock,
  MapPin,
  Tag,
  User,
  ArrowRight,
  Folder,
  Camera,
  FileText,
  FileVideo,
  UploadCloud,
  ExternalLink,
  ZoomIn,
} from "lucide-react";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { INITIAL_CASES, type CaseItem, type CaseMediaItem } from "@/features/cases/types";

const EvidenceUploadDialog = dynamic(
  () => import("./evidence/evidence-upload-dialog").then((mod) => mod.EvidenceUploadDialog),
  { ssr: false }
);
export { INITIAL_CASES, type CaseItem, type CaseMediaItem };

const MotionTableBody = motion.create(TableBody);

function CaseRowActions({
  caseItem,
  isSelected,
  onToggleSelect,
}: {
  caseItem: CaseItem;
  isSelected: boolean;
  onToggleSelect: () => void;
}) {
  const [hoveredAction, setHoveredAction] = React.useState<string | null>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-7 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
          />
        }
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={6}
        className="w-36 p-1 rounded-xl shadow-xl bg-card/95 backdrop-blur-xl border-2 border-border overflow-hidden"
        onPointerLeave={() => setHoveredAction(null)}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -6 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-0.5"
        >
          <DropdownMenuItem
            render={<Link href={`/case-details/${caseItem.caseNumber}`} />}
            onPointerEnter={() => setHoveredAction("details")}
            className="relative z-0 group flex items-center justify-between cursor-pointer px-2.5 py-1.5 rounded-md transition-colors focus:text-accent-foreground hover:text-accent-foreground bg-transparent! text-xs font-medium"
          >
            {hoveredAction === "details" && (
              <motion.div
                layoutId={`row-action-hover-${caseItem.id}`}
                className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                transition={{
                  type: "spring",
                  bounce: 0.3,
                  duration: 0.4,
                }}
              />
            )}
            <span>View Details</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={onToggleSelect}
            onPointerEnter={() => setHoveredAction("select")}
            className="relative z-0 group flex items-center justify-between cursor-pointer px-2.5 py-1.5 rounded-md transition-colors focus:text-accent-foreground hover:text-accent-foreground bg-transparent! text-xs font-medium"
          >
            {hoveredAction === "select" && (
              <motion.div
                layoutId={`row-action-hover-${caseItem.id}`}
                className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                transition={{
                  type: "spring",
                  bounce: 0.3,
                  duration: 0.4,
                }}
              />
            )}
            <span>{isSelected ? "Deselect" : "Select"}</span>
          </DropdownMenuItem>
        </motion.div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface CasesTableProps {
  initialCases?: CaseItem[];
  totalCount?: number;
  initialPage?: number;
  pageSize?: number;
  initialFilters?: {
    q?: string;
    status?: string | null;
    type?: string | null;
    from?: string;
    to?: string;
  };
}

export function CasesTable({
  initialCases = [],
  totalCount: serverTotalCount,
  initialPage = 1,
  pageSize: propPageSize = 10,
  initialFilters,
}: CasesTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = React.useTransition();

  // Keep local state synchronized with server-paginated results while supporting live media additions
  const [prevInitial, setPrevInitial] = React.useState(initialCases);
  const [localCases, setLocalCases] = React.useState<CaseItem[]>(initialCases);
  if (initialCases !== prevInitial) {
    setPrevInitial(initialCases);
    setLocalCases(initialCases);
  }

  const allCases = localCases;

  const handleMediaAdded = (caseId: string, mediaItem: CaseMediaItem) => {
    const safeMediaItem: CaseMediaItem = {
      ...mediaItem,
      fileUrl:
        getSafeStorageUrl(mediaItem.fileUrl, "/images/evidence/cctv_footage_01.jpg") ||
        mediaItem.fileUrl,
    };
    setLocalCases((prev) =>
      prev.map((c) =>
        c.id === caseId
          ? { ...c, media: [safeMediaItem, ...(c.media || [])] }
          : c
      )
    );
  };

  // Filter states initialized from URL-backed server props
  const [searchTerm, setSearchTerm] = React.useState(initialFilters?.q || "");
  const [statusFilter, setStatusFilter] = React.useState<string | null>(initialFilters?.status || null);
  const [typeFilter, setTypeFilter] = React.useState<string | null>(initialFilters?.type || null);
  const [dateRange, setDateRange] = React.useState<DateRange | undefined>(() => {
    const from = initialFilters?.from ? new Date(initialFilters.from) : undefined;
    const to = initialFilters?.to ? new Date(initialFilters.to) : undefined;
    if (from && !Number.isNaN(from.getTime())) {
      return { from, to: to && !Number.isNaN(to.getTime()) ? to : undefined };
    }
    return undefined;
  });
  const [hoveredStatus, setHoveredStatus] = React.useState<string | null>(null);
  const [hoveredType, setHoveredType] = React.useState<string | null>(null);

  // Selection states
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(
    () => new Set(allCases[0]?.id ? [allCases[0].id] : [])
  );
  // Active case for Case Details Preview
  const [activeCaseId, setActiveCaseId] = React.useState<string>(
    () => allCases[0]?.id || ""
  );
  const activeCase =
    allCases.find((c) => c.id === activeCaseId) ||
    allCases[0] ||
    null;

  // Server-backed pagination state
  const [prevPage, setPrevPage] = React.useState(initialPage);
  const [currentPage, setCurrentPage] = React.useState(initialPage);
  if (initialPage !== prevPage) {
    setPrevPage(initialPage);
    setCurrentPage(initialPage);
  }
  const pageSize = propPageSize || 10;

  // Push URL query changes through Next.js App Router (debounced 300ms for search).
  // Tracks latest query signature so stale responses cannot overwrite newer filters.
  const isFirstRenderRef = React.useRef(true);
  const latestQueryRef = React.useRef("");

  const navigateWithFilters = React.useCallback(
    (next: {
      q: string;
      status: string | null;
      type: string | null;
      dateRange?: DateRange;
      page: number;
    }) => {
      const qs = new URLSearchParams();
      if (next.q.trim()) qs.set("q", next.q.trim());
      if (next.status && next.status !== "ALL") qs.set("status", next.status);
      if (next.type && next.type !== "ALL") qs.set("type", next.type);
      if (next.dateRange?.from) qs.set("from", next.dateRange.from.toISOString().slice(0, 10));
      if (next.dateRange?.to) qs.set("to", next.dateRange.to.toISOString().slice(0, 10));
      if (next.page > 1) qs.set("page", String(next.page));
      if (pageSize !== 10) qs.set("pageSize", String(pageSize));
      const queryString = qs.toString();
      const targetUrl = queryString ? `${pathname}?${queryString}` : pathname;
      if (targetUrl === latestQueryRef.current) return;
      latestQueryRef.current = targetUrl;
      startTransition(() => {
        router.replace(targetUrl, { scroll: false });
      });
    },
    [pathname, pageSize, router]
  );

  React.useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      navigateWithFilters({
        q: searchTerm,
        status: statusFilter,
        type: typeFilter,
        dateRange,
        page: currentPage,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, statusFilter, typeFilter, dateRange, currentPage, navigateWithFilters]);

  // Pagination uses authoritative server totalCount over the entire filtered DB dataset
  const isServerPaginated = serverTotalCount !== undefined;
  const totalItems = isServerPaginated ? serverTotalCount : allCases.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const currentCases = isServerPaginated
    ? allCases
    : allCases.slice(startIndex, startIndex + pageSize);

  // Selection handlers
  const isAllSelected =
    currentCases.length > 0 && currentCases.every((c) => selectedIds.has(c.id));

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (isAllSelected) {
      currentCases.forEach((c) => next.delete(c.id));
    } else {
      currentCases.forEach((c) => next.add(c.id));
    }
    setSelectedIds(next);
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  // Status badge styling helper matching dashboard table
  const renderStatusBadge = (status: CaseItem["status"] | string) => {
    const norm = (status || "").toLowerCase();
    if (norm.includes("archive")) {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400 whitespace-nowrap">
          Archived
        </span>
      );
    }
    if (norm.includes("investigat")) {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-[#665AEF]/40 bg-[#665AEF]/15 px-2 py-0.5 text-[11px] font-medium text-[#a594fd] whitespace-nowrap">
          Under Investigation
        </span>
      );
    }
    if (norm === "open") {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-400 whitespace-nowrap">
          Open
        </span>
      );
    }
    if (norm === "solved") {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400 whitespace-nowrap">
          Solved
        </span>
      );
    }
    if (norm === "cold") {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-medium text-cyan-400 whitespace-nowrap">
          Cold
        </span>
      );
    }
    if (norm === "closed") {
      return (
        <span className="inline-flex items-center rounded-[4px] border-2 border-border/80 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
          Closed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-[4px] border-2 border-border/80 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
        {status}
      </span>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start w-full">
      {/* Left Column: Cases Table (Reduced horizontally to col-span-8 to give required spacing for details component) */}
      <div className="xl:col-span-8 2xl:col-span-8 space-y-4 min-w-0">
        {/* 1. Filter Bar matching reference image with border-2 */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search cases by title, ID, location, or suspect..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 pl-9.5 rounded-lg border-2 border-border bg-card/60 text-sm placeholder:text-muted-foreground/70 focus-visible:border-[#665AEF] focus-visible:ring-1 focus-visible:ring-[#665AEF]"
            />
          </div>

          <div className="flex flex-wrap items-end gap-2.5 sm:gap-3">
            {/* Status Dropdown */}
            <div className="space-y-1 shrink-0">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Status
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      className="h-10 min-w-32.5 justify-between rounded-lg border-2 border-border bg-card/60 px-3 text-xs sm:text-sm font-normal hover:bg-muted/60 hover:text-foreground cursor-pointer"
                    />
                  }
                >
                  <span>{statusFilter || "All Statuses"}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  side="bottom"
                  sideOffset={6}
                  className="w-44 p-1 rounded-xl shadow-xl bg-card/95 backdrop-blur-xl border-2 border-border overflow-hidden"
                  onPointerLeave={() => setHoveredStatus(null)}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-0.5"
                  >
                    {[
                      "All Statuses",
                      "Open",
                      "Under Investigation",
                      "Solved",
                      "Closed",
                      "Archived",
                    ].map((status) => {
                      const isAll = status === "All Statuses";
                      return (
                        <DropdownMenuItem
                          key={status}
                          onPointerEnter={() => setHoveredStatus(status)}
                          onClick={() => {
                            setStatusFilter(isAll ? null : status);
                            setCurrentPage(1);
                          }}
                          className="relative z-0 group flex items-center justify-between cursor-pointer px-2.5 py-1.5 rounded-md transition-colors focus:text-accent-foreground hover:text-accent-foreground bg-transparent! text-xs font-medium"
                        >
                          {hoveredStatus === status && (
                            <motion.div
                              layoutId="status-filter-hover"
                              className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                              transition={{
                                type: "spring",
                                bounce: 0.3,
                                duration: 0.4,
                              }}
                            />
                          )}
                          <span>{status}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </motion.div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Case Type Dropdown */}
            <div className="space-y-1 shrink-0">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Case Type
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      className="h-10 min-w-32.5 justify-between rounded-lg border-2 border-border bg-card/60 px-3 text-xs sm:text-sm font-normal hover:bg-muted/60 hover:text-foreground cursor-pointer"
                    />
                  }
                >
                  <span>{typeFilter || "All Types"}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  side="bottom"
                  sideOffset={6}
                  className="w-44 max-h-80 overflow-y-auto no-scrollbar scrollbar-none [&::-webkit-scrollbar]:hidden p-1 rounded-xl shadow-xl bg-card/95 backdrop-blur-xl border-2 border-border"
                  onPointerLeave={() => setHoveredType(null)}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-0.5"
                  >
                    {[
                      "All Types",
                      "Theft",
                      "Missing Person",
                      "Fraud",
                      "Assault",
                      "Unknown",
                      "Identity",
                      "Cyber",
                      "Homicide",
                      "Property Crime",
                    ].map((t) => {
                      const isAll = t === "All Types";
                      return (
                        <DropdownMenuItem
                          key={t}
                          onPointerEnter={() => setHoveredType(t)}
                          onClick={() => {
                            setTypeFilter(isAll ? null : t);
                            setCurrentPage(1);
                          }}
                          className="relative z-0 group flex items-center justify-between cursor-pointer px-2.5 py-1.5 rounded-md transition-colors focus:text-accent-foreground hover:text-accent-foreground bg-transparent! text-xs font-medium"
                        >
                          {hoveredType === t && (
                            <motion.div
                              layoutId="type-filter-hover"
                              className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                              transition={{
                                type: "spring",
                                bounce: 0.3,
                                duration: 0.4,
                              }}
                            />
                          )}
                          <span>{t}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </motion.div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Date Range Picker */}
            <div className="space-y-1 shrink-0">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Date Range
              </span>
              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      variant="outline"
                      className="h-10 min-w-37.5 justify-between rounded-lg border-2 border-border bg-card/60 px-3 text-xs sm:text-sm font-normal hover:bg-muted/60 hover:text-foreground cursor-pointer"
                    />
                  }
                >
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="size-3.5 text-muted-foreground" />
                    <span>
                      {dateRange?.from ? (
                        dateRange.to ? (
                          <>
                            {format(dateRange.from, "MMM d")} -{" "}
                            {format(dateRange.to, "MMM d")}
                          </>
                        ) : (
                          format(dateRange.from, "MMM d, yyyy")
                        )
                      ) : (
                        "Select range"
                      )}
                    </span>
                  </div>
                  <ChevronDown className="size-3.5 text-muted-foreground opacity-70 shrink-0" />
                </PopoverTrigger>
                <PopoverContent
                  className="w-auto p-0 border-2 border-border bg-card/95 backdrop-blur-xl shadow-xl rounded-xl overflow-hidden"
                  align="end"
                  side="bottom"
                  sideOffset={6}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <Calendar
                      mode="range"
                      selected={dateRange}
                      onSelect={(range) => {
                        setDateRange(range);
                        setCurrentPage(1);
                      }}
                      numberOfMonths={2}
                    />
                  </motion.div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </div>

        {/* 2. Table Container with border-2 */}
        <div
          aria-busy={isPending}
          className={cn(
            "rounded-xl border-2 border-border bg-card/40 overflow-hidden shadow-xs [&>div]:overflow-x-auto [&>div]:scrollbar-none [&>div::-webkit-scrollbar]:hidden transition-opacity duration-150",
            isPending && "opacity-65"
          )}
        >
          <Table>
            <TableHeader className="bg-card/70 border-b-2 border-border/60">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-9 px-2.5 py-3">
                  <Checkbox
                    checked={isAllSelected}
                    onCheckedChange={toggleSelectAll}
                    aria-label="Select all cases"
                  />
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Case ID
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Title
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Type
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Location
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Date
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase px-2.5 py-3 whitespace-nowrap">
                  Status
                </TableHead>
                <TableHead className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase text-right pr-3 py-3 whitespace-nowrap w-12">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <AnimatePresence mode="wait" initial={false}>
              <MotionTableBody
                key={`${typeFilter || "all"}-${statusFilter || "all"}-${currentPage}-${searchTerm}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="divide-y divide-border/40"
              >
                {currentCases.map((c) => {
                  const isSelected = selectedIds.has(c.id) || activeCaseId === c.id;
                  return (
                    <TableRow
                      key={c.id}
                      data-state={isSelected ? "selected" : undefined}
                      className={cn(
                        "transition-colors hover:bg-muted/30 cursor-pointer",
                        isSelected && "bg-[#665AEF]/15 hover:bg-[#665AEF]/20"
                      )}
                      onClick={() => {
                        setActiveCaseId(c.id);
                        toggleSelect(c.id);
                      }}
                    >
                      <TableCell
                        className="w-9 px-2.5 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => {
                            setActiveCaseId(c.id);
                            toggleSelect(c.id);
                          }}
                          aria-label={`Select ${c.caseNumber}`}
                        />
                      </TableCell>
                      <TableCell className="font-heading text-xs font-medium text-foreground px-2.5 py-3 whitespace-nowrap">
                        <Link
                          href={`/case-details/${c.caseNumber}`}
                          className="hover:text-[#a594fd] transition-colors"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {c.caseNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium text-sm text-foreground px-2.5 py-3 whitespace-nowrap max-w-32.5 2xl:max-w-42.5 truncate">
                        {c.title}
                      </TableCell>
                      <TableCell className="px-2.5 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium bg-muted/60 text-muted-foreground border-2 border-border/50 whitespace-nowrap">
                          {c.type}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground px-2.5 py-3 whitespace-nowrap">
                        {c.location}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground px-2.5 py-3 whitespace-nowrap">
                        {c.date}
                      </TableCell>
                      <TableCell className="px-2.5 py-3 whitespace-nowrap">
                        {renderStatusBadge(c.status)}
                      </TableCell>
                      <TableCell
                        className="text-right pr-3 py-3 whitespace-nowrap w-12"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <CaseRowActions
                          caseItem={c}
                          isSelected={isSelected}
                          onToggleSelect={() => toggleSelect(c.id)}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}

                {currentCases.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-12 text-center text-sm text-muted-foreground"
                    >
                      No cases match your filters.
                    </TableCell>
                  </TableRow>
                )}
              </MotionTableBody>
            </AnimatePresence>
          </Table>

          {/* 3. Table Pagination Footer with border-t-2 */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t-2 border-border/40 text-xs text-muted-foreground bg-card/20">
            <div>
              Showing {totalItems === 0 ? 0 : startIndex + 1} to{" "}
              {Math.min(startIndex + pageSize, totalItems)} of {totalItems} cases
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="size-8 rounded-md text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="size-4" />
              </Button>

              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                <Button
                  key={pageNum}
                  variant={currentPage === pageNum ? "default" : "ghost"}
                  size="xs"
                  onClick={() => setCurrentPage(pageNum)}
                  style={{
                    fontFamily:
                      'var(--font-inter), "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                  }}
                  className={cn(
                    "size-8 rounded-md text-xs font-medium font-inter tabular-nums transition-colors cursor-pointer",
                    currentPage === pageNum
                      ? "bg-[#665AEF] hover:bg-[#5749DF] text-white shadow-xs shadow-[#665AEF]/25"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {pageNum}
                </Button>
              ))}

              <Button
                variant="ghost"
                size="icon-xs"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="size-8 rounded-md text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Case Details Component (col-span-4) matching screenshot */}
      <div className="xl:col-span-4 2xl:col-span-4 xl:sticky xl:top-6 min-w-0">
        <CaseDetailsPreview caseItem={activeCase} onMediaAdded={handleMediaAdded} />
      </div>
    </div>
  );
}

interface CaseDetailsPreviewProps {
  caseItem?: CaseItem | null;
  onMediaAdded?: (caseId: string, mediaItem: CaseMediaItem) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function SafeMediaImage({
  src,
  alt,
  category,
  priority = false,
  className,
}: {
  src: string;
  alt: string;
  category?: string;
  priority?: boolean;
  className?: string;
}) {
  const fallbackSrc =
    category === "SKETCH"
      ? "/images/sketches/sketch-01.jpg"
      : "/images/evidence/cctv_footage_01.jpg";

  const resolvedInitial = React.useMemo(() => {
    return getSafeStorageUrl(src, fallbackSrc) || src || fallbackSrc;
  }, [src, fallbackSrc]);

  const [imgSrc, setImgSrc] = React.useState(resolvedInitial);
  const [hasError, setHasError] = React.useState(false);

  React.useEffect(() => {
    const safe = getSafeStorageUrl(src, fallbackSrc) || src || fallbackSrc;
    setImgSrc(safe);
    setHasError(false);
  }, [src, fallbackSrc]);

  return (
    <Image
      src={hasError ? fallbackSrc : imgSrc || fallbackSrc}
      alt={alt}
      fill
      unoptimized
      className={className || "object-cover transition-opacity duration-300"}
      sizes="(max-width: 1280px) 100vw, 400px"
      priority={priority}
      onError={() => {
        if (!hasError) {
          setHasError(true);
          setImgSrc(fallbackSrc);
        }
      }}
    />
  );
}

function CaseDetailsPreview({ caseItem, onMediaAdded }: CaseDetailsPreviewProps) {
  const [mediaIndex, setMediaIndex] = React.useState(0);
  const [isUploadOpen, setIsUploadOpen] = React.useState(false);
  const [isMediaModalOpen, setIsMediaModalOpen] = React.useState(false);

  // Sync index when selected case changes
  React.useEffect(() => {
    setMediaIndex(0);
  }, [caseItem?.id]);

  if (!caseItem) {
    return (
      <div className="rounded-xl border-2 border-border bg-card/40 p-8 shadow-xs flex flex-col items-center justify-center text-center gap-3 text-muted-foreground min-h-[360px]">
        <Folder className="size-8 text-[#665AEF]/40" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">No Case Selected</p>
          <p className="text-xs text-muted-foreground">Select an active investigation file from the ledger to inspect evidence and case intelligence.</p>
        </div>
      </div>
    );
  }

  const mediaList: CaseMediaItem[] = caseItem.media || [];
  const totalMedia = mediaList.length;
  const currentMedia = totalMedia > 0 ? mediaList[Math.min(mediaIndex, totalMedia - 1)] : null;

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMediaIndex((prev) => (prev > 0 ? prev - 1 : totalMedia - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMediaIndex((prev) => (prev < totalMedia - 1 ? prev + 1 : 0));
  };

  // Status text only (no badge) for the card
  const renderStatusText = (status: CaseItem["status"] | string) => {
    const norm = (status || "").toLowerCase();
    if (norm.includes("archive")) {
      return (
        <span className="text-xs font-semibold text-amber-400 whitespace-nowrap">
          Archived
        </span>
      );
    }
    if (norm.includes("investigat")) {
      return (
        <span className="text-xs font-semibold text-[#a594fd] whitespace-nowrap">
          Under Investigation
        </span>
      );
    }
    if (norm === "open") {
      return (
        <span className="text-xs font-semibold text-blue-400 whitespace-nowrap">
          Open
        </span>
      );
    }
    if (norm === "solved") {
      return (
        <span className="text-xs font-semibold text-emerald-400 whitespace-nowrap">
          Solved
        </span>
      );
    }
    if (norm === "cold") {
      return (
        <span className="text-xs font-semibold text-cyan-400 whitespace-nowrap">
          Cold
        </span>
      );
    }
    if (norm === "closed") {
      return (
        <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
          Closed
        </span>
      );
    }
    return (
      <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
        {status}
      </span>
    );
  };

  return (
    <>
      <div className="rounded-xl border-2 border-border bg-card/40 p-4 sm:p-5 shadow-xs overflow-hidden">
        <div className="relative grid grid-cols-1 grid-rows-1">
          <AnimatePresence initial={false}>
            <motion.div
              key={caseItem.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="col-start-1 row-start-1 w-full flex flex-col gap-4"
            >
              {/* Dynamic Evidence Media Carousel */}
              {currentMedia ? (
                <div
                  onClick={() => setIsMediaModalOpen(true)}
                  className="relative aspect-video w-full rounded-lg overflow-hidden border border-border/60 bg-black/80 shadow-inner group cursor-pointer"
                >
                  {currentMedia.category === "VIDEO" ? (
                    <video
                      src={getSafeStorageUrl(currentMedia.fileUrl) || currentMedia.fileUrl}
                      controls={false}
                      className="w-full h-full object-cover"
                    />
                  ) : currentMedia.category === "DOCUMENT" || currentMedia.category === "AUDIO" ? (
                    <div className="w-full h-full bg-zinc-950/80 p-4 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {currentMedia.category}
                        </Badge>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {formatBytes(currentMedia.fileSize)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <FileText className="size-6 text-[#a594fd] shrink-0" />
                        <p className="text-xs font-medium text-foreground truncate">
                          {currentMedia.fileName}
                        </p>
                      </div>
                      <span className="text-[10px] text-muted-foreground/70">
                        Click to inspect file
                      </span>
                    </div>
                  ) : (
                    <SafeMediaImage
                      src={currentMedia.fileUrl}
                      alt={currentMedia.title}
                      category={currentMedia.category}
                      priority
                    />
                  )}

                  {/* Timestamp & Camera ID / Source Overlay */}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 font-heading font-semibold text-[10px] tracking-wider text-white/90 bg-black/70 backdrop-blur-xs px-2 py-0.5 rounded border border-white/10 shadow-xs">
                    <span
                      className={cn(
                        "size-1.5 rounded-full animate-pulse",
                        currentMedia.category === "VIDEO" ? "bg-rose-500" : "bg-emerald-400"
                      )}
                    />
                    <span>
                      {currentMedia.metadata?.cameraName ||
                        (currentMedia.category === "VIDEO"
                          ? "CAM-01 [REC]"
                          : currentMedia.category === "SKETCH"
                          ? "AI COMPOSITE"
                          : "EVIDENCE PHOTO")}
                    </span>
                  </div>

                  <div className="absolute bottom-2.5 left-2.5 font-mono text-[10px] text-white/80 bg-black/60 px-1.5 py-0.5 rounded border border-white/10">
                    {currentMedia.metadata?.timestamp || caseItem.date}
                  </div>

                  {/* Navigation arrows for Evidence Carousel */}
                  {totalMedia > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="absolute left-2 top-1/2 -translate-y-1/2 size-7 rounded-full bg-black/60 hover:bg-black/85 text-white/90 hover:text-white backdrop-blur-xs border-2 border-white/20 flex items-center justify-center transition-all cursor-pointer z-10 shadow-md"
                        aria-label="Previous camera angle"
                      >
                        <ChevronLeft className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleNext}
                        className="absolute right-2 top-1/2 -translate-y-1/2 size-7 rounded-full bg-black/60 hover:bg-black/85 text-white/90 hover:text-white backdrop-blur-xs border-2 border-white/20 flex items-center justify-center transition-all cursor-pointer z-10 shadow-md"
                        aria-label="Next camera angle"
                      >
                        <ChevronRight className="size-4" />
                      </button>
                    </>
                  )}

                  {/* Bottom-right 1/N Pagination badge */}
                  <div className="absolute bottom-2.5 right-2.5 font-mono text-[10px] text-white/90 bg-black/75 backdrop-blur-xs px-2 py-0.5 rounded border border-white/10 tabular-nums">
                    {mediaIndex + 1}/{totalMedia}
                  </div>
                </div>
              ) : (
                <div className="relative aspect-video w-full rounded-lg overflow-hidden border-2 border-dashed border-border/60 bg-muted/15 flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <Camera className="size-7 text-muted-foreground/40" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-foreground">No Evidence Attached</p>
                    <p className="text-[10px] text-muted-foreground max-w-[210px]">
                      Photos, CCTV video, and forensic documents will render here once uploaded.
                    </p>
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsUploadOpen(true);
                    }}
                    className="mt-1 h-7 text-xs gap-1.5 cursor-pointer hover:bg-muted/60"
                  >
                    <UploadCloud className="size-3.5" />
                    <span>Attach Evidence</span>
                  </Button>
                </div>
              )}

              {/* Case Header: Case ID & Status Text */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="font-heading text-xs font-semibold text-muted-foreground tracking-wider">
                  {caseItem.caseNumber}
                </span>
                {renderStatusText(caseItem.status)}
              </div>

              {/* Case Title & Description */}
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold tracking-tight text-foreground font-heading">
                  {caseItem.title}
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                  {caseItem.description || "No formal incident description cataloged for this case."}
                </p>
              </div>

              {/* Metadata Detail List matching screenshot */}
              <div className="space-y-3 pt-1 text-xs text-muted-foreground">
                {/* Row 1: Date & Time */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="size-3.5 text-muted-foreground/80 shrink-0" />
                    <span className="text-foreground/90 font-medium">{caseItem.date}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="size-3.5 text-muted-foreground/80 shrink-0" />
                    <span className="text-foreground/90 font-medium">{caseItem.timestamp || "09:14 PM"}</span>
                  </div>
                </div>

                {/* Row 2: Location */}
                <div className="flex items-center gap-2">
                  <MapPin className="size-3.5 text-muted-foreground/80 shrink-0" />
                  <span className="text-foreground/90 font-medium">{caseItem.location}</span>
                </div>

                {/* Row 3: Case Type */}
                <div className="flex items-center gap-2">
                  <Tag className="size-3.5 text-muted-foreground/80 shrink-0" />
                  <span className="text-foreground/90 font-medium">{caseItem.type}</span>
                </div>

                {/* Row 4: Suspect / Assignee */}
                <div className="flex items-center gap-2">
                  <User className="size-3.5 text-muted-foreground/80 shrink-0" />
                  <span className="text-foreground/90 font-medium">
                    {caseItem.assignedTo || "Lead Investigator"}
                  </span>
                </div>
              </div>

              {/* Bottom CTA Button */}
              <div className="pt-2 mt-auto">
                <Button
                  className="w-full h-10 rounded-lg bg-[#665AEF] hover:bg-[#5749DF] text-white text-sm font-medium shadow-sm shadow-[#665AEF]/25 flex items-center justify-center gap-2 cursor-pointer transition-all"
                  render={<Link href={`/case-details/${caseItem.caseNumber}`} />}
                  nativeButton={false}
                >
                  <span>View Case Details</span>
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Full Evidence Inspection Modal */}
      {currentMedia && (
        <Dialog open={isMediaModalOpen} onOpenChange={setIsMediaModalOpen}>
          <DialogContent className="sm:max-w-2xl p-0 overflow-hidden bg-card border border-border">
            <DialogHeader className="p-4 border-b">
              <div className="flex items-center justify-between pr-6">
                <DialogTitle className="text-sm font-semibold">{currentMedia.title}</DialogTitle>
                <Badge variant="outline" className="font-mono text-xs">
                  {currentMedia.category}
                </Badge>
              </div>
              <DialogDescription className="text-xs text-muted-foreground">
                Forensic evidence record • {caseItem.caseNumber}
              </DialogDescription>
            </DialogHeader>
            <div className="p-4 flex flex-col items-center justify-center bg-black/90 min-h-[300px]">
              {currentMedia.category === "VIDEO" ? (
                <video
                  src={currentMedia.fileUrl}
                  controls
                  autoPlay
                  className="max-h-[460px] rounded"
                />
              ) : currentMedia.category === "DOCUMENT" || currentMedia.category === "AUDIO" ? (
                <div className="flex flex-col items-center gap-3 p-8 text-center text-white">
                  <FileText className="size-12 text-[#a594fd]" />
                  <p className="text-sm font-medium">{currentMedia.fileName}</p>
                  <p className="text-xs text-zinc-400 font-mono">
                    {formatBytes(currentMedia.fileSize)}
                  </p>
                  <a
                    href={currentMedia.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#a594fd] hover:underline mt-2"
                  >
                    <span>Open / Download File</span>
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : (
                <div className="relative aspect-auto max-h-[460px] w-full h-[360px]">
                  <SafeMediaImage
                    src={currentMedia.fileUrl}
                    alt={currentMedia.title}
                    category={currentMedia.category}
                    className="object-contain"
                  />
                </div>
              )}
            </div>
            <DialogFooter className="p-3 border-t bg-muted/20 flex justify-between">
              <span className="text-xs text-muted-foreground font-mono self-center">
                Uploaded: {new Date(currentMedia.uploadedAt).toLocaleDateString()}
              </span>
              <DialogClose render={<Button variant="outline" size="sm">Close</Button>} />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Attach Evidence Upload Dialog */}
      <EvidenceUploadDialog
        open={isUploadOpen}
        onOpenChange={setIsUploadOpen}
        caseId={caseItem.id}
        caseNumber={caseItem.caseNumber}
        onAddEvidence={(item) => {
          const newMedia: CaseMediaItem = {
            id: item.id,
            title: item.name,
            category: (item.type?.toUpperCase() as CaseMediaItem["category"]) || "IMAGE",
            source: item.source || "INVESTIGATOR",
            fileUrl: item.previewImage || "",
            fileName: item.name,
            fileSize: 1024 * 1024,
            mimeType: item.type === "Video" ? "video/mp4" : "image/jpeg",
            uploadedAt: new Date().toISOString(),
            metadata: {
              cameraName: item.camId,
              timestamp: item.timestamp,
              location: item.location,
            },
          };
          onMediaAdded?.(caseItem.id, newMedia);
          setIsUploadOpen(false);
        }}
      />
    </>
  );
}
