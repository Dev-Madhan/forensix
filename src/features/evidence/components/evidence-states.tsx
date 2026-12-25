"use client";

import { AlertCircle, FolderOpen, Plus, RefreshCw, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export function EvidenceGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col gap-2.5">
          <Skeleton className="aspect-[16/10] w-full rounded-[10px]" />
          <div className="flex flex-col gap-1.5 px-0.5">
            <Skeleton className="h-4 w-3/4 rounded" />
            <Skeleton className="h-3 w-1/2 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EvidenceListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border-2 border-border/70 bg-card/75 p-4">
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export function EvidenceEmptyState({
  onUploadClick,
}: {
  onUploadClick: () => void;
}) {
  return (
    <Empty className="py-16">
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-10 rounded-lg border-2 border-border/70 bg-secondary/50 text-[#a594fd]"
        >
          <FolderOpen />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold text-foreground">
          No evidence uploaded yet
        </EmptyTitle>
        <EmptyDescription className="max-w-sm text-muted-foreground">
          Upload evidence to organize and review files related to your investigations.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          onClick={onUploadClick}
          className="h-10 gap-2 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-4 text-sm font-medium text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
        >
          <Plus data-icon="inline-start" className="size-4" />
          <span>Upload Evidence</span>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function EvidenceNoResultsState({
  onClearFilters,
}: {
  onClearFilters: () => void;
}) {
  return (
    <Empty className="py-16">
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-10 rounded-lg border-2 border-border/70 bg-secondary/50 text-muted-foreground"
        >
          <SearchX />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold text-foreground">
          No evidence found
        </EmptyTitle>
        <EmptyDescription className="max-w-sm text-muted-foreground">
          Try adjusting your search or clearing the selected filters.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          variant="outline"
          onClick={onClearFilters}
          className="h-9 rounded-lg border-2 border-border/80 bg-secondary/40 px-4 text-xs font-medium text-foreground hover:bg-secondary/80 cursor-pointer"
        >
          Clear Filters
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function EvidenceErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive" className="border-2">
      <AlertCircle />
      <AlertTitle>Unable to load evidence</AlertTitle>
      <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span>{message}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="shrink-0 gap-1.5 rounded-lg border-2 border-destructive/40 bg-card text-xs text-foreground hover:bg-muted cursor-pointer"
        >
          <RefreshCw data-icon="inline-start" className="size-3.5" />
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}
