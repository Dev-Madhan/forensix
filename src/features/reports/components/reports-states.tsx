import { FileText, AlertCircle, SearchX, Plus, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty";

export function ReportsLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-10 w-40 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card
            key={i}
            className="flex flex-col justify-between gap-3 rounded-xl border-2 border-border/70 bg-card/75 p-5"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="size-4 rounded-sm" />
            </div>
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-3 w-28" />
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card className="rounded-xl border-2 border-border/70 bg-card/75 p-5">
          <Skeleton className="mb-4 h-5 w-40" />
          <Skeleton className="h-[250px] w-full rounded-lg" />
        </Card>
        <Card className="rounded-xl border-2 border-border/70 bg-card/75 p-5">
          <Skeleton className="mb-4 h-5 w-36" />
          <Skeleton className="h-[250px] w-full rounded-lg" />
        </Card>
      </div>

      <Card className="rounded-xl border border-border/70 bg-card/75 p-5">
        <Skeleton className="mb-4 h-5 w-36" />
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      </Card>
    </div>
  );
}

export function ReportsEmptyState({
  onGenerateClick,
}: {
  onGenerateClick: () => void;
}) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-10 rounded-lg border-2 border-border/70 bg-secondary/50 text-[#a594fd]">
          <FileText />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold text-foreground">
          No reports yet
        </EmptyTitle>
        <EmptyDescription className="text-muted-foreground">
          Generate your first report to start documenting investigation activity.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          onClick={onGenerateClick}
          className="h-10 gap-2 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-4 text-sm font-medium text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
        >
          <Plus data-icon="inline-start" className="size-4" />
          <span>Generate Report</span>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ReportsNoMatchesState({
  onClearFilters,
}: {
  onClearFilters: () => void;
}) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-10 rounded-lg border-2 border-border/70 bg-secondary/50 text-muted-foreground">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold text-foreground">
          No matching reports
        </EmptyTitle>
        <EmptyDescription className="text-muted-foreground">
          Adjust your search query or active filters to see matching records.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          variant="outline"
          onClick={onClearFilters}
          className="rounded-lg border-2 border-border bg-secondary/40 text-sm text-foreground hover:bg-secondary/80 cursor-pointer"
        >
          Clear filters
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ReportsErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>Unable to load reports</AlertTitle>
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
