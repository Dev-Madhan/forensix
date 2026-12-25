"use client";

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
import { buildPaginationPages } from "../metadata";

interface ReportsPaginationProps {
  currentPage: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

export function ReportsPagination({
  currentPage,
  pageSize,
  totalCount,
  onPageChange,
  disabled = false,
}: ReportsPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalCount, safePage * pageSize);
  const pages = buildPaginationPages(safePage, totalPages);

  return (
    <div className="flex flex-col gap-3 border-t-2 border-border/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="text-xs text-muted-foreground tabular-nums sm:text-[13px]">
        {totalCount === 0
          ? "Showing 0 of 0 reports"
          : `Showing ${startItem} to ${endItem} of ${totalCount.toLocaleString()} reports`}
      </p>

      <Pagination className="justify-start sm:justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              disabled={disabled || safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
              className="size-8 rounded-lg border-2 border-border/80 bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground disabled:opacity-40"
            />
          </PaginationItem>

          {pages.map((entry, idx) =>
            entry === "ellipsis" ? (
              <PaginationItem key={`ellipsis-${idx}`}>
                <PaginationEllipsis className="text-muted-foreground" />
              </PaginationItem>
            ) : (
              <PaginationItem key={entry}>
                <PaginationButton
                  isActive={entry === safePage}
                  disabled={disabled}
                  onClick={() => onPageChange(entry)}
                  aria-label={`Page ${entry}`}
                  className={cn(
                    "size-8 rounded-lg text-xs font-medium tabular-nums",
                    entry === safePage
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
              disabled={disabled || safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
              className="size-8 rounded-lg border-2 border-border/80 bg-secondary/40 text-muted-foreground hover:bg-secondary/80 hover:text-foreground disabled:opacity-40"
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}
