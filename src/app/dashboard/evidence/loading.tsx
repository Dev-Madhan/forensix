import { AppSidebar } from "@/components/layout/app-sidebar";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { EvidenceGridSkeleton } from "@/features/evidence/components/evidence-states";

export default function EvidenceLoading() {
  return (
    <SidebarProvider>
      <AppSidebar skipSessionFetch />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border/40">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-vertical:h-4" />
            <Skeleton className="h-4 w-28" />
          </div>
        </header>
        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-4 w-80 max-w-full" />
            </div>
            <Skeleton className="h-10 w-40 rounded-lg" />
          </div>
          <div className="flex gap-5 border-b border-border/60 pb-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-4 w-20" />
            ))}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
            <Skeleton className="h-9 w-full max-w-md rounded-lg" />
            <div className="flex gap-2">
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-36 rounded-lg" />
              <Skeleton className="h-9 w-16 rounded-lg" />
            </div>
          </div>
          <EvidenceGridSkeleton count={8} />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
