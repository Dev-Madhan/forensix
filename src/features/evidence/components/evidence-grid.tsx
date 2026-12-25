"use client";

import * as React from "react";
import gsap from "gsap";
import { motion, useReducedMotion } from "motion/react";
import {
  Archive,
  ArchiveRestore,
  AudioLines,
  Download,
  ExternalLink,
  Eye,
  FileText,
  MoreHorizontal,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  formatDuration,
  formatEvidenceBytes,
  formatEvidenceTimestamp,
  type EvidenceRecordItem,
} from "../types";
import { EVIDENCE_MOTION_DURATION, EVIDENCE_MOTION_EASE, prefersReducedMotion } from "../motion";

interface EvidenceGridProps {
  items: EvidenceRecordItem[];
  selectedId: string | null;
  checkedIds: Set<string>;
  inspectorOpen: boolean;
  onSelect: (item: EvidenceRecordItem) => void;
  onEdit?: (item: EvidenceRecordItem) => void;
  onArchive?: (item: EvidenceRecordItem) => void;
  onToggleCheck: (id: string) => void;
  onDownload: (item: EvidenceRecordItem) => void;
  onOpenCase: (caseNumber: string) => void;
  onDelete: (item: EvidenceRecordItem) => void;
}

function EvidenceThumbnailMedia({ item }: { item: EvidenceRecordItem }) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const [imgLoaded, setImgLoaded] = React.useState(false);
  const durationLabel = formatDuration(item.durationSec);

  if (item.category === "IMAGE" && item.thumbnailUrl && !imgFailed) {
    return (
      <>
        <img
          src={item.thumbnailUrl}
          alt={item.title}
          loading="lazy"
          decoding="async"
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgFailed(true)}
          className={cn(
            "h-full w-full object-cover transition-opacity duration-300",
            imgLoaded ? "opacity-100" : "opacity-0"
          )}
        />
        {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-zinc-900" />}
      </>
    );
  }

  if (item.category === "VIDEO") {
    return (
      <div className="relative flex h-full w-full items-center justify-center bg-zinc-950">
        <div className="flex size-10 items-center justify-center rounded-full border border-white/25 bg-black/65 text-white transition-colors duration-200 group-hover:border-[#665AEF]/70 group-hover:bg-[#665AEF]/80">
          <Play className="ml-0.5 size-4 fill-current" />
        </div>
        {durationLabel && (
          <span className="absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-100 tabular-nums">
            {durationLabel}
          </span>
        )}
        <span className="absolute top-2 left-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
          {item.fileExt}
        </span>
      </div>
    );
  }

  if (item.category === "AUDIO") {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-2 bg-zinc-950 px-4">
        <AudioLines className="size-7 text-[#a594fd]" />
        <span className="text-[11px] font-medium text-zinc-400">
          {item.fileExt} Audio · {formatEvidenceBytes(item.fileSize)}
        </span>
        {durationLabel && (
          <span className="absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-100 tabular-nums">
            {durationLabel}
          </span>
        )}
      </div>
    );
  }

  if (item.category === "DOCUMENT") {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-1.5 bg-zinc-950 px-4">
        <FileText className="size-7 text-zinc-400" />
        <span className="max-w-full truncate text-[11px] font-medium text-zinc-300">
          {item.fileExt}
          {item.pageCount ? ` · ${item.pageCount}p` : ""}
        </span>
        <span className="text-[10.5px] text-zinc-500">
          {formatEvidenceBytes(item.fileSize)}
        </span>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-zinc-950 px-4">
      <span className="text-sm font-semibold tracking-wider text-zinc-300 uppercase">
        {item.fileExt}
      </span>
      <span className="text-[11px] text-zinc-500">
        {formatEvidenceBytes(item.fileSize)}
      </span>
    </div>
  );
}

export function EvidenceGrid({
  items,
  selectedId,
  checkedIds,
  inspectorOpen,
  onSelect,
  onEdit,
  onArchive,
  onToggleCheck,
  onDownload,
  onOpenCase,
  onDelete,
}: EvidenceGridProps) {
  const reducedMotion = useReducedMotion();
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const sig = items.map((i) => i.id).join(",");

  // Scoped GSAP staggered entrance for visible gallery items
  React.useEffect(() => {
    const container = gridRef.current;
    if (!container || items.length === 0) return;
    if (reducedMotion || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const cards = Array.from(
        container.querySelectorAll<HTMLElement>("[data-evidence-card]")
      ).slice(0, 24);
      if (cards.length === 0) return;

      gsap.fromTo(
        cards,
        { opacity: 0, y: 10 },
        {
          opacity: 1,
          y: 0,
          duration: EVIDENCE_MOTION_DURATION.itemEntrance,
          stagger: 0.028,
          ease: EVIDENCE_MOTION_EASE.gsapOut,
          clearProps: "transform",
        }
      );
    }, container);

    return () => ctx.revert();
  }, [sig, items.length, reducedMotion]);

  return (
    <div
      ref={gridRef}
      className={cn(
        "grid gap-x-4 gap-y-6 sm:gap-x-5",
        inspectorOpen
          ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
          : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
      )}
    >
      {items.map((item) => {
        const isSelected = selectedId === item.id;
        const isChecked = checkedIds.has(item.id);

        return (
          <article
            key={item.id}
            data-evidence-card="true"
            className={cn(
              "group relative flex min-w-0 flex-col gap-2.5 rounded-[12px] p-1.5 transition-colors duration-150",
              isSelected
                ? "bg-[#665AEF]/[0.08] ring-1 ring-[#665AEF]/70"
                : isChecked
                ? "bg-[#665AEF]/[0.05] ring-1 ring-[#665AEF]/45"
                : "hover:bg-zinc-900/45"
            )}
          >
            {/* 16:10 Media Thumbnail */}
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[9px] bg-zinc-950 ring-1 ring-border/70">
              <button
                type="button"
                onClick={() => onSelect(item)}
                aria-label={`Inspect ${item.title}`}
                className="block h-full w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#665AEF]"
              >
                <motion.div
                  whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                  transition={{
                    duration: EVIDENCE_MOTION_DURATION.hover,
                    ease: EVIDENCE_MOTION_EASE.framer,
                  }}
                  className="relative h-full w-full"
                >
                  <EvidenceThumbnailMedia item={item} />
                </motion.div>
              </button>

              {/* Multi-selection checkbox revealed on hover/checked */}
              <div
                className={cn(
                  "absolute top-2 left-2 z-10 transition-opacity duration-150",
                  isChecked
                    ? "opacity-100"
                    : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <Checkbox
                  checked={isChecked}
                  onCheckedChange={() => onToggleCheck(item.id)}
                  aria-label={`Select ${item.title}`}
                  className="size-4.5 rounded-[4px] border-white/50 bg-black/70 data-checked:border-[#665AEF] data-checked:bg-[#665AEF] data-checked:text-white"
                />
              </div>
            </div>

            {/* Minimal Content-First Metadata */}
            <div className="flex min-w-0 items-start justify-between gap-2 px-0.5">
              <button
                type="button"
                onClick={() => onSelect(item)}
                className="flex min-w-0 flex-1 flex-col gap-0.5 text-left cursor-pointer"
              >
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span className="truncate text-[14px] leading-snug font-medium text-foreground" />
                    }
                  >
                    {item.title}
                  </TooltipTrigger>
                  <TooltipContent>{item.title}</TooltipContent>
                </Tooltip>
                <span className="truncate text-[12.5px] text-muted-foreground tabular-nums">
                  {item.caseNumber} · {formatEvidenceBytes(item.fileSize)}
                </span>
                <span className="truncate text-[12px] text-muted-foreground/75 tabular-nums">
                  {formatEvidenceTimestamp(item.uploadedAt)}
                </span>
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Actions for ${item.title}`}
                      className="size-7 shrink-0 rounded-md text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100 group-hover:opacity-100 cursor-pointer"
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={6}
                  className="w-44 rounded-xl border-2 border-border bg-card/95 p-1 text-foreground shadow-xl backdrop-blur-xl"
                >
                  <DropdownMenuItem
                    onClick={() => onSelect(item)}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium"
                  >
                    <Eye className="size-3.5 text-muted-foreground" />
                    Inspect
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onDownload(item)}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium"
                  >
                    <Download className="size-3.5 text-muted-foreground" />
                    Download
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onOpenCase(item.caseNumber)}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium"
                  >
                    <ExternalLink className="size-3.5 text-muted-foreground" />
                    Open Case
                  </DropdownMenuItem>
                  {item.canEdit && onEdit && (
                    <DropdownMenuItem
                      onClick={() => onEdit(item)}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium"
                    >
                      <Pencil className="size-3.5 text-muted-foreground" />
                      Edit Details
                    </DropdownMenuItem>
                  )}
                  {item.canEdit && onArchive && (
                    <DropdownMenuItem
                      onClick={() => onArchive(item)}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium"
                    >
                      {item.status === "ARCHIVED" ? (
                        <>
                          <ArchiveRestore className="size-3.5 text-muted-foreground" />
                          Restore
                        </>
                      ) : (
                        <>
                          <Archive className="size-3.5 text-muted-foreground" />
                          Archive
                        </>
                      )}
                    </DropdownMenuItem>
                  )}
                  {item.canDelete && (
                    <>
                      <DropdownMenuSeparator className="opacity-50" />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onDelete(item)}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </article>
        );
      })}
    </div>
  );
}
