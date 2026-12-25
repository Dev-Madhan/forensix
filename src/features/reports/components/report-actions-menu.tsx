"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  MoreHorizontal,
  Eye,
  FileSearch,
  Download,
  FileOutput,
  Copy,
  RefreshCw,
  Archive,
  ArchiveRestore,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
import { Button } from "@/components/ui/button";
import type { ForensicReportFormat, ReportListItem } from "../metadata";

interface ReportActionsMenuProps {
  report: ReportListItem;
  onView: (report: ReportListItem) => void;
  onPreview: (report: ReportListItem) => void;
  onDownload: (report: ReportListItem, format?: ForensicReportFormat) => void;
  onMutate: (report: ReportListItem, action: "archive" | "restore" | "regenerate") => Promise<void>;
  onDelete: (report: ReportListItem) => Promise<void>;
}

const HOVER_SPRING = { type: "spring", bounce: 0.3, duration: 0.4 } as const;

export function ReportActionsMenu({
  report,
  onView,
  onPreview,
  onDownload,
  onMutate,
  onDelete,
}: ReportActionsMenuProps) {
  const [open, setOpen] = React.useState(false);
  const [hoveredItem, setHoveredItem] = React.useState<string | null>(null);
  const [hoveredSubItem, setHoveredSubItem] = React.useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const canDownload = report.status === "COMPLETED" || report.status === "ARCHIVED";
  const layoutKey = `report-actions-hover-${report.id}`;
  const subLayoutKey = `report-actions-sub-hover-${report.id}`;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(report.reportNumber);
      toast.success(`Copied ${report.reportNumber} to clipboard`);
    } catch {
      toast.error("Unable to copy report ID.");
    }
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(report);
      setDeleteOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${report.reportNumber}`}
              className="size-8 rounded-md border-2 border-transparent text-muted-foreground transition-colors hover:border-border/60 hover:bg-muted/70 hover:text-foreground cursor-pointer"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <AnimatePresence>
          {open && (
            <DropdownMenuContent
              align="end"
              sideOffset={8}
              className="w-52 overflow-hidden rounded-xl border-2 border-border bg-card/95 p-1 text-foreground shadow-xl backdrop-blur-xl"
            >
              <DropdownMenuGroup
                className="space-y-0.5"
                onPointerLeave={() => setHoveredItem(null)}
              >
                <DropdownMenuItem
                  onPointerEnter={() => setHoveredItem("view")}
                  onClick={() => onView(report)}
                  className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                >
                  {hoveredItem === "view" && (
                    <motion.div
                      layoutId={layoutKey}
                      className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                      transition={HOVER_SPRING}
                    />
                  )}
                  <Eye className="size-4 text-muted-foreground/80" />
                  <span>View Report</span>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onPointerEnter={() => setHoveredItem("preview")}
                  onClick={() => onPreview(report)}
                  className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                >
                  {hoveredItem === "preview" && (
                    <motion.div
                      layoutId={layoutKey}
                      className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                      transition={HOVER_SPRING}
                    />
                  )}
                  <FileSearch className="size-4 text-muted-foreground/80" />
                  <span>Preview Report</span>
                </DropdownMenuItem>

                <DropdownMenuItem
                  disabled={!canDownload}
                  onPointerEnter={() => setHoveredItem("download")}
                  onClick={() => onDownload(report)}
                  className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                >
                  {hoveredItem === "download" && canDownload && (
                    <motion.div
                      layoutId={layoutKey}
                      className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                      transition={HOVER_SPRING}
                    />
                  )}
                  <Download className="size-4 text-muted-foreground/80" />
                  <span>Download Report</span>
                </DropdownMenuItem>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger
                    disabled={!canDownload}
                    onPointerEnter={() => setHoveredItem("export")}
                    className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                  >
                    {hoveredItem === "export" && canDownload && (
                      <motion.div
                        layoutId={layoutKey}
                        className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                        transition={HOVER_SPRING}
                      />
                    )}
                    <FileOutput className="size-4 text-muted-foreground/80" />
                    <span>Export As</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="rounded-xl border-2 border-border bg-card/95 p-1 text-foreground shadow-xl backdrop-blur-xl">
                    <DropdownMenuGroup
                      className="space-y-0.5"
                      onPointerLeave={() => setHoveredSubItem(null)}
                    >
                      {(
                        [
                          { id: "PDF", label: "PDF Document (.pdf)" },
                          { id: "DOCX", label: "Word Document (.docx)" },
                          { id: "CSV", label: "Spreadsheet (.csv)" },
                        ] as const
                      ).map((fmt) => (
                        <DropdownMenuItem
                          key={fmt.id}
                          onPointerEnter={() => setHoveredSubItem(fmt.id)}
                          onClick={() => onDownload(report, fmt.id)}
                          className="relative z-0 flex cursor-pointer items-center rounded-md bg-transparent! px-2.5 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                        >
                          {hoveredSubItem === fmt.id && (
                            <motion.div
                              layoutId={subLayoutKey}
                              className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                              transition={HOVER_SPRING}
                            />
                          )}
                          <span>{fmt.label}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuItem
                  onPointerEnter={() => setHoveredItem("copy")}
                  onClick={handleCopyId}
                  className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                >
                  {hoveredItem === "copy" && (
                    <motion.div
                      layoutId={layoutKey}
                      className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                      transition={HOVER_SPRING}
                    />
                  )}
                  <Copy className="size-4 text-muted-foreground/80" />
                  <span>Copy Report ID</span>
                </DropdownMenuItem>
              </DropdownMenuGroup>

              {(report.canArchive || report.canDelete) && (
                <>
                  <DropdownMenuSeparator className="opacity-50" />
                  <DropdownMenuGroup
                    className="space-y-0.5"
                    onPointerLeave={() => setHoveredItem(null)}
                  >
                    {report.canArchive && (
                      <DropdownMenuItem
                        onPointerEnter={() => setHoveredItem("regenerate")}
                        onClick={() => onMutate(report, "regenerate")}
                        className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                      >
                        {hoveredItem === "regenerate" && (
                          <motion.div
                            layoutId={layoutKey}
                            className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                            transition={HOVER_SPRING}
                          />
                        )}
                        <RefreshCw className="size-4 text-muted-foreground/80" />
                        <span>New Version (v{report.version + 1})</span>
                      </DropdownMenuItem>
                    )}
                    {report.canArchive && report.status !== "ARCHIVED" && (
                      <DropdownMenuItem
                        onPointerEnter={() => setHoveredItem("archive")}
                        onClick={() => onMutate(report, "archive")}
                        className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                      >
                        {hoveredItem === "archive" && (
                          <motion.div
                            layoutId={layoutKey}
                            className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                            transition={HOVER_SPRING}
                          />
                        )}
                        <Archive className="size-4 text-muted-foreground/80" />
                        <span>Archive Report</span>
                      </DropdownMenuItem>
                    )}
                    {report.canArchive && report.status === "ARCHIVED" && (
                      <DropdownMenuItem
                        onPointerEnter={() => setHoveredItem("restore")}
                        onClick={() => onMutate(report, "restore")}
                        className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                      >
                        {hoveredItem === "restore" && (
                          <motion.div
                            layoutId={layoutKey}
                            className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                            transition={HOVER_SPRING}
                          />
                        )}
                        <ArchiveRestore className="size-4 text-muted-foreground/80" />
                        <span>Restore Report</span>
                      </DropdownMenuItem>
                    )}
                    {report.canDelete && (
                      <>
                        <DropdownMenuSeparator className="opacity-50" />
                        <DropdownMenuItem
                          variant="destructive"
                          onPointerEnter={() => setHoveredItem("delete")}
                          onClick={() => setDeleteOpen(true)}
                          className="relative z-0 group flex cursor-pointer items-center gap-2 rounded-md bg-transparent! px-2 py-1.5 text-[13px] font-medium text-destructive transition-colors hover:text-destructive focus:text-destructive"
                        >
                          {hoveredItem === "delete" && (
                            <motion.div
                              layoutId={layoutKey}
                              className="absolute inset-0 z-[-1] rounded-md bg-destructive/15"
                              transition={HOVER_SPRING}
                            />
                          )}
                          <Trash2 className="size-4" />
                          <span>Delete Report</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          )}
        </AnimatePresence>
      </DropdownMenu>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="border-2 border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Report {report.reportNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove{" "}
              <span className="font-medium text-foreground">
                &ldquo;{report.title}&rdquo;
              </span>{" "}
              and its generated report file. Linked case files, evidence records,
              and criminal database entries will{" "}
              <span className="font-medium text-foreground">not</span> be deleted.
              This action is recorded in the audit ledger.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-lg border-2 border-border/80"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              onClick={handleConfirmDelete}
              className="rounded-lg border-2 border-rose-600 bg-rose-600 text-white hover:border-rose-700 hover:bg-rose-700"
            >
              {isDeleting ? "Deleting..." : "Delete Report"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
