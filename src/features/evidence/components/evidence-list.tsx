"use client";

import * as React from "react";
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
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_CATEGORY_LABELS,
  EVIDENCE_STATUS_LABELS,
  EVIDENCE_STATUS_TEXT_CLASS,
  EVIDENCE_TYPE_TEXT_CLASS,
  formatEvidenceBytes,
  formatEvidenceTimestamp,
  type EvidenceRecordItem,
} from "../types";
import { EVIDENCE_ROW_VARIANTS } from "../motion";

interface EvidenceListProps {
  items: EvidenceRecordItem[];
  selectedId: string | null;
  checkedIds: Set<string>;
  onSelect: (item: EvidenceRecordItem) => void;
  onEdit?: (item: EvidenceRecordItem) => void;
  onArchive?: (item: EvidenceRecordItem) => void;
  onToggleCheck: (id: string) => void;
  onToggleAll: (checked: boolean) => void;
  onDownload: (item: EvidenceRecordItem) => void;
  onOpenCase: (caseNumber: string) => void;
  onDelete: (item: EvidenceRecordItem) => void;
}

function ListMiniThumb({ item }: { item: EvidenceRecordItem }) {
  const [failed, setFailed] = React.useState(false);

  if (item.category === "IMAGE" && item.thumbnailUrl && !failed) {
    return (
      <img
        src={item.thumbnailUrl}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-8 w-12 shrink-0 rounded-md object-cover ring-1 ring-border/70"
      />
    );
  }
  return (
    <div className="flex h-8 w-12 shrink-0 items-center justify-center rounded-md bg-zinc-950 ring-1 ring-border/70">
      {item.category === "VIDEO" ? (
        <Play className="size-3.5 text-zinc-400" />
      ) : item.category === "AUDIO" ? (
        <AudioLines className="size-3.5 text-[#a594fd]" />
      ) : (
        <FileText className="size-3.5 text-zinc-400" />
      )}
    </div>
  );
}

/**
 * Minimal list table matching Forensix Cases & Reports styling:
 * plain colored text for Type and Status (no badges, borders, pills, or icons).
 */
export function EvidenceList({
  items,
  selectedId,
  checkedIds,
  onSelect,
  onEdit,
  onArchive,
  onToggleCheck,
  onToggleAll,
  onDownload,
  onOpenCase,
  onDelete,
}: EvidenceListProps) {
  const reducedMotion = useReducedMotion();
  const allChecked = items.length > 0 && items.every((i) => checkedIds.has(i.id));

  return (
    <div className="overflow-x-auto rounded-xl border-2 border-border/70 bg-card/75">
      <Table className="w-full min-w-[1120px] table-fixed">
        <TableHeader>
          <TableRow className="border-b border-border/50 hover:bg-transparent">
            <TableHead className="w-11 px-4">
              <Checkbox
                checked={allChecked}
                onCheckedChange={(v) => onToggleAll(Boolean(v))}
                aria-label="Select all evidence on page"
                className="data-checked:border-[#665AEF] data-checked:bg-[#665AEF] data-checked:text-white"
              />
            </TableHead>
            <TableHead className="h-10 px-3 text-xs font-medium text-muted-foreground">
              Evidence Name
            </TableHead>
            <TableHead className="h-10 w-[106px] px-3 text-xs font-medium text-muted-foreground">
              Evidence ID
            </TableHead>
            <TableHead className="h-10 w-[112px] px-3 text-xs font-medium text-muted-foreground">
              Case
            </TableHead>
            <TableHead className="h-10 w-[86px] px-3 text-xs font-medium text-muted-foreground">
              Type
            </TableHead>
            <TableHead className="h-10 w-[124px] px-3 text-xs font-medium text-muted-foreground">
              Uploaded By
            </TableHead>
            <TableHead className="h-10 w-[166px] px-3 text-xs font-medium text-muted-foreground">
              Date Added
            </TableHead>
            <TableHead className="h-10 w-[84px] px-3 text-xs font-medium text-muted-foreground">
              Size
            </TableHead>
            <TableHead className="h-10 w-[96px] px-3 text-xs font-medium text-muted-foreground">
              Status
            </TableHead>
            <TableHead className="h-10 w-[64px] px-4 text-right text-xs font-medium text-muted-foreground">
              Actions
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, idx) => {
            const isSelected = selectedId === item.id;
            const isChecked = checkedIds.has(item.id);
            const typeLabel = EVIDENCE_CATEGORY_LABELS[item.category];
            const statusLabel = EVIDENCE_STATUS_LABELS[item.status] || item.status;

            return (
              <motion.tr
                key={item.id}
                data-slot="table-row"
                custom={idx}
                variants={EVIDENCE_ROW_VARIANTS}
                initial={reducedMotion ? false : "hidden"}
                animate="visible"
                className={cn(
                  "border-b border-border/40 transition-colors duration-150",
                  isSelected
                    ? "bg-[#665AEF]/[0.09]"
                    : "hover:bg-muted/40"
                )}
              >
                <TableCell className="px-4 py-2.5">
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={() => onToggleCheck(item.id)}
                    aria-label={`Select ${item.title}`}
                    className="data-checked:border-[#665AEF] data-checked:bg-[#665AEF] data-checked:text-white"
                  />
                </TableCell>
                <TableCell className="overflow-hidden px-3 py-2.5">
                  <button
                    type="button"
                    title={item.title}
                    onClick={() => onSelect(item)}
                    className="flex w-full min-w-0 max-w-full items-center gap-3 overflow-hidden text-left cursor-pointer"
                  >
                    <ListMiniThumb item={item} />
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground transition-colors hover:text-[#a594fd]">
                      {item.title}
                    </span>
                  </button>
                </TableCell>
                <TableCell className="overflow-hidden px-3 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                  {item.shortId}
                </TableCell>
                <TableCell className="overflow-hidden px-3 py-2.5 text-[13px] text-secondary-foreground whitespace-nowrap tabular-nums">
                  {item.caseNumber}
                </TableCell>
                <TableCell className="overflow-hidden px-3 py-2.5">
                  <span
                    className={cn(
                      "block truncate text-[13px] font-medium whitespace-nowrap",
                      EVIDENCE_TYPE_TEXT_CLASS[item.category]
                    )}
                  >
                    {typeLabel}
                  </span>
                </TableCell>
                <TableCell className="overflow-hidden px-3 py-2.5 text-[13px] text-secondary-foreground">
                  <span className="block truncate">{item.uploadedByName}</span>
                </TableCell>
                <TableCell className="px-3 py-2.5 text-[13px] text-secondary-foreground whitespace-nowrap tabular-nums">
                  {formatEvidenceTimestamp(item.uploadedAt)}
                </TableCell>
                <TableCell className="px-3 py-2.5 text-[13px] text-secondary-foreground whitespace-nowrap tabular-nums">
                  {formatEvidenceBytes(item.fileSize)}
                </TableCell>
                <TableCell className="px-3 py-2.5">
                  <span
                    className={cn(
                      "text-[13px] font-medium whitespace-nowrap",
                      EVIDENCE_STATUS_TEXT_CLASS[item.status] || "text-zinc-400"
                    )}
                  >
                    {statusLabel}
                  </span>
                </TableCell>
                <TableCell className="px-4 py-2.5 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Actions for ${item.title}`}
                          className="size-7 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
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
                </TableCell>
              </motion.tr>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
