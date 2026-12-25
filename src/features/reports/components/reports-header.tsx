"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RealtimeConnectionStatus } from "../hooks/use-reports-realtime";

interface ReportsHeaderProps {
  title?: string;
  description?: string;
  onGenerateClick: () => void;
  disabled?: boolean;
  /** Kept optional for callers; real-time sync runs silently without a header badge. */
  connectionStatus?: RealtimeConnectionStatus;
}

export function ReportsHeader({
  title = "Reports",
  description = "Generate, view, and export comprehensive reports on investigations, criminals, and system activity.",
  onGenerateClick,
  disabled = false,
}: ReportsHeaderProps) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <Button
          type="button"
          onClick={onGenerateClick}
          disabled={disabled}
          className="h-10 gap-2 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-4 text-sm font-medium text-white shadow-sm shadow-[#665AEF]/25 transition-colors hover:border-[#5749DF] hover:bg-[#5749DF] focus-visible:ring-3 focus-visible:ring-[#665AEF]/40 cursor-pointer"
        >
          <Plus data-icon="inline-start" className="size-4" />
          <span>Generate Report</span>
        </Button>
      </div>
    </div>
  );
}
