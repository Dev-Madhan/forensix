"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  CalendarIcon,
  Check,
  ChevronDown,
  FileText,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import {
  CLASSIFICATION_LABEL,
  CLASSIFICATION_RANK,
  REPORT_CLASSIFICATIONS,
  REPORT_FORMATS,
  REPORT_SECTION_META,
  REPORT_TYPES,
  REPORT_TYPE_FULL_LABEL,
  canAccessClassification,
  type ForensicReportClassification,
  type ForensicReportFormat,
  type ForensicReportType,
  type RelatedRecordSummary,
  type ReportDetailItem,
  type ReportSectionId,
} from "../metadata";

interface RelatedRecordOption {
  id: string;
  label: string;
  subtitle: string;
  kind: "case" | "criminal" | "system";
}

interface GenerateReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (report: ReportDetailItem) => void;
  userRole?: string;
  sourceUpdatedToken?: number;
}

const HOVER_SPRING = { type: "spring", bounce: 0.3, duration: 0.4 } as const;

const CONTROL_SURFACE_CLASS =
  "h-10 rounded-[8px] border-2 border-zinc-800 bg-zinc-900/65 dark:bg-zinc-900/65 text-[14px] text-zinc-100 placeholder:text-zinc-500 transition-[background-color,border-color,box-shadow] duration-150 hover:border-zinc-700 hover:bg-zinc-900/90 focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20 aria-invalid:border-rose-500/70 aria-invalid:ring-2 aria-invalid:ring-rose-500/20";

const DEFAULT_SECTIONS: ReportSectionId[] = [
  "executive_summary",
  "case_information",
  "evidence_details",
  "suspect_information",
];

const FORMAT_SUBTITLE: Record<ForensicReportFormat, string> = {
  PDF: "Print-ready A4",
  DOCX: "Editable Word",
  CSV: "Structured table",
};

function createClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rpt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function GenerateReportDialog({
  open,
  onOpenChange,
  onCreated,
  userRole = "INVESTIGATOR",
  sourceUpdatedToken = 0,
}: GenerateReportDialogProps) {
  const [title, setTitle] = React.useState("");
  const [lastSuggestedTitle, setLastSuggestedTitle] = React.useState("");
  const titleRef = React.useRef("");
  const lastSuggestedRef = React.useRef("");
  React.useEffect(() => {
    titleRef.current = title;
  }, [title]);
  React.useEffect(() => {
    lastSuggestedRef.current = lastSuggestedTitle;
  }, [lastSuggestedTitle]);
  const [type, setType] = React.useState<ForensicReportType>("CASE_REPORT");
  const [relatedRecordId, setRelatedRecordId] = React.useState("");
  const [relatedRecordLabel, setRelatedRecordLabel] = React.useState("");
  const [recordOpen, setRecordOpen] = React.useState(false);
  const [recordSearch, setRecordSearch] = React.useState("");
  const [recordOptions, setRecordOptions] = React.useState<RelatedRecordOption[]>([]);
  const [recordPage, setRecordPage] = React.useState(1);
  const [hasMoreRecords, setHasMoreRecords] = React.useState(false);
  const [loadingRecords, setLoadingRecords] = React.useState(false);
  const [recordError, setRecordError] = React.useState<string | null>(null);
  const [activeOptionIdx, setActiveOptionIdx] = React.useState(0);

  const [recordSummary, setRecordSummary] =
    React.useState<RelatedRecordSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = React.useState(false);
  const [liveUpdateBanner, setLiveUpdateBanner] = React.useState(false);

  const [dateRange, setDateRange] = React.useState<DateRange | undefined>(undefined);
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const [includedSections, setIncludedSections] =
    React.useState<ReportSectionId[]>(DEFAULT_SECTIONS);
  const [exportFormat, setExportFormat] = React.useState<ForensicReportFormat>("PDF");
  const [classification, setClassification] =
    React.useState<ForensicReportClassification>("LAW_ENFORCEMENT_SENSITIVE");
  const [notes, setNotes] = React.useState("");

  const [typeMenuOpen, setTypeMenuOpen] = React.useState(false);
  const [hoveredType, setHoveredType] = React.useState<string | null>(null);
  const [classMenuOpen, setClassMenuOpen] = React.useState(false);
  const [hoveredClass, setHoveredClass] = React.useState<string | null>(null);

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [submitStage, setSubmitStage] = React.useState("");
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string>(createClientIdempotencyKey());
  const prevSourceTokenRef = React.useRef<number>(sourceUpdatedToken);

  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const recordTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const recordSearchRef = React.useRef<HTMLInputElement | null>(null);
  const sectionsRef = React.useRef<HTMLFieldSetElement | null>(null);
  const dateTriggerRef = React.useRef<HTMLButtonElement | null>(null);

  const relevantSections = React.useMemo(
    () => REPORT_SECTION_META.filter((s) => s.relevantTypes.includes(type)),
    [type]
  );

  const selectedRelevantCount = React.useMemo(() => {
    const allowed = new Set(relevantSections.map((s) => s.id));
    return includedSections.filter((id) => allowed.has(id)).length;
  }, [includedSections, relevantSections]);

  const minRequiredClassification = recordSummary?.minClassification ?? null;
  const isDirty = Boolean(
    (title.trim() && title.trim() !== lastSuggestedTitle) ||
      relatedRecordId ||
      dateRange?.from ||
      notes.trim()
  );

  // Rotate idempotency key on open & focus title
  React.useEffect(() => {
    if (!open) return;
    idempotencyKeyRef.current = createClientIdempotencyKey();
    const frame = requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  React.useEffect(() => {
    if (!recordOpen) return;
    const frame = requestAnimationFrame(() => {
      recordSearchRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [recordOpen]);

  // Debounced server-side searchable records fetch with AbortController
  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingRecords(true);
      setRecordError(null);
      try {
        const params = new URLSearchParams({
          type,
          q: recordSearch,
          page: String(recordPage),
          pageSize: "20",
        });
        const res = await fetch(`/api/reports/records?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Unable to load authorized records.");
        const data = (await res.json()) as {
          records?: RelatedRecordOption[];
          hasMore?: boolean;
        };
        const fetched = data.records || [];
        setRecordOptions((prev) =>
          recordPage === 1 ? fetched : [...prev, ...fetched]
        );
        setHasMoreRecords(Boolean(data.hasMore));
        if (recordPage === 1) setActiveOptionIdx(0);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setRecordError(
            err instanceof Error ? err.message : "Failed to search records."
          );
          if (recordPage === 1) setRecordOptions([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingRecords(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, type, recordSearch, recordPage]);

  // Live section counts + sensitivity minimum fetch when record/type/date changes
  React.useEffect(() => {
    if (!open) return;
    const targetId =
      relatedRecordId ||
      (type === "DATABASE_SEARCH" ||
      type === "ANALYTICS_REPORT" ||
      type === "SYSTEM_ACTIVITY"
        ? "SYSTEM_ALL"
        : "");
    if (!targetId) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingSummary(true);
      try {
        const sp = new URLSearchParams({ type });
        if (dateRange?.from) sp.set("from", dateRange.from.toISOString().slice(0, 10));
        if (dateRange?.to) sp.set("to", dateRange.to.toISOString().slice(0, 10));
        const res = await fetch(
          `/api/reports/records/${encodeURIComponent(targetId)}/summary?${sp.toString()}`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { summary?: RelatedRecordSummary };
        if (!data.summary) return;
        const summary = data.summary;
        setRecordSummary(summary);

        // Auto-suggest title only if empty or matching prior suggestion
        if (
          !titleRef.current.trim() ||
          titleRef.current.trim() === lastSuggestedRef.current
        ) {
          titleRef.current = summary.suggestedTitle;
          lastSuggestedRef.current = summary.suggestedTitle;
          setTitle(summary.suggestedTitle);
          setLastSuggestedTitle(summary.suggestedTitle);
        }

        // Bump classification upward if selected record requires higher sensitivity
        setClassification((prev) => {
          if (
            CLASSIFICATION_RANK[prev] <
            CLASSIFICATION_RANK[summary.minClassification]
          ) {
            return canAccessClassification(userRole, summary.minClassification)
              ? summary.minClassification
              : prev;
          }
          return prev;
        });

        if (sourceUpdatedToken !== prevSourceTokenRef.current) {
          prevSourceTokenRef.current = sourceUpdatedToken;
          setLiveUpdateBanner(true);
        }
      } catch {
        // Ignore abort / transient summary refresh error
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSummary(false);
        }
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, type, relatedRecordId, dateRange, userRole, sourceUpdatedToken]);

  const bumpDraftKey = () => {
    idempotencyKeyRef.current = createClientIdempotencyKey();
  };

  const handleTypeChange = (next: ForensicReportType) => {
    setType(next);
    setRelatedRecordId("");
    setRelatedRecordLabel("");
    setRecordSearch("");
    setRecordPage(1);
    setRecordSummary(null);
    setLiveUpdateBanner(false);
    setErrors((prev) => ({ ...prev, record: "" }));
    bumpDraftKey();
    const nextAllowed = REPORT_SECTION_META.filter((s) =>
      s.relevantTypes.includes(next)
    );
    const allowedIds = new Set(nextAllowed.map((s) => s.id));
    setIncludedSections((prev) => {
      const kept = prev.filter((id) => allowedIds.has(id));
      const base = kept.length > 0 ? kept : nextAllowed.slice(0, 4).map((s) => s.id);
      return Array.from(new Set<ReportSectionId>(["executive_summary", ...base]));
    });
  };

  const toggleSection = (id: ReportSectionId, checked: boolean) => {
    if (id === "executive_summary" && !checked) return; // Mandatory section
    bumpDraftKey();
    setIncludedSections((prev) =>
      checked
        ? Array.from(new Set([...prev, id]))
        : prev.filter((s) => s !== id)
    );
    if (checked && errors.sections) {
      setErrors((prev) => ({ ...prev, sections: "" }));
    }
  };

  const handleSelectAllSections = () => {
    bumpDraftKey();
    setIncludedSections(relevantSections.map((s) => s.id));
    if (errors.sections) setErrors((prev) => ({ ...prev, sections: "" }));
  };

  const handleClearOptionalSections = () => {
    bumpDraftKey();
    setIncludedSections(["executive_summary"]);
  };

  const selectRecord = (opt: RelatedRecordOption) => {
    bumpDraftKey();
    setRelatedRecordId(opt.id);
    setRelatedRecordLabel(opt.label);
    setLiveUpdateBanner(false);
    setRecordOpen(false);
    if (errors.record) setErrors((prev) => ({ ...prev, record: "" }));
  };

  const handleClearRecord = () => {
    bumpDraftKey();
    setRelatedRecordId("");
    setRelatedRecordLabel("");
    setRecordSummary(null);
    setLiveUpdateBanner(false);
  };

  const handleRecordKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (recordOptions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveOptionIdx((idx) => (idx + 1) % recordOptions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveOptionIdx((idx) =>
        idx - 1 < 0 ? recordOptions.length - 1 : idx - 1
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = recordOptions[activeOptionIdx];
      if (chosen) selectRecord(chosen);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setRecordOpen(false);
    }
  };

  const resetForm = () => {
    setTitle("");
    setLastSuggestedTitle("");
    setRelatedRecordId("");
    setRelatedRecordLabel("");
    setRecordSearch("");
    setRecordPage(1);
    setRecordSummary(null);
    setLiveUpdateBanner(false);
    setDateRange(undefined);
    setNotes("");
    setErrors({});
    setSubmitStage("");
    setConfirmDiscard(false);
    bumpDraftKey();
  };

  const handleRequestClose = (nextOpen: boolean) => {
    if (submitting) return;
    if (nextOpen) {
      onOpenChange(true);
      return;
    }
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onOpenChange(false);
  };

  const handleForceDiscard = () => {
    resetForm();
    onOpenChange(false);
  };

  const scrollToAndFocus = (key: string) => {
    if (key === "title") {
      titleInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      titleInputRef.current?.focus();
    } else if (key === "record") {
      recordTriggerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      recordTriggerRef.current?.focus();
    } else if (key === "dateRange") {
      dateTriggerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      dateTriggerRef.current?.focus();
    } else if (key === "sections") {
      sectionsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const validate = (): { valid: boolean; firstKey: string | null } => {
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 3) {
      nextErrors.title = "Enter a report title of at least 3 characters.";
    }
    if (
      (type === "CASE_REPORT" ||
        type === "EVIDENCE_REPORT" ||
        type === "SUSPECT_PROFILE") &&
      !relatedRecordId
    ) {
      nextErrors.record = "Select an authorized record for this report type.";
    }
    if (dateRange?.from && dateRange?.to && dateRange.from > dateRange.to) {
      nextErrors.dateRange = "Start date must be on or before end date.";
    }
    if (selectedRelevantCount === 0) {
      nextErrors.sections = "Select at least one section to include.";
    }
    if (
      minRequiredClassification &&
      CLASSIFICATION_RANK[classification] <
        CLASSIFICATION_RANK[minRequiredClassification]
    ) {
      nextErrors.classification = `Minimum classification for this source is ${CLASSIFICATION_LABEL[minRequiredClassification]}.`;
    }
    setErrors(nextErrors);
    const orderedKeys = ["title", "classification", "record", "dateRange", "sections"];
    const firstKey = orderedKeys.find((k) => Boolean(nextErrors[k])) || null;
    return { valid: !firstKey, firstKey };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setConfirmDiscard(false);

    const { valid, firstKey } = validate();
    if (!valid) {
      if (firstKey) scrollToAndFocus(firstKey);
      return;
    }

    setSubmitting(true);
    setSubmitStage("Validating access & compiling authorized records...");
    setErrors((prev) => ({ ...prev, submit: "" }));

    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          type,
          relatedRecordId: relatedRecordId || null,
          dateFrom: dateRange?.from
            ? dateRange.from.toISOString().slice(0, 10)
            : null,
          dateTo: dateRange?.to ? dateRange.to.toISOString().slice(0, 10) : null,
          includedSections: includedSections.filter((id) =>
            relevantSections.some((s) => s.id === id)
          ),
          format: exportFormat,
          classification,
          notes: notes.trim(),
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });

      setSubmitStage("Finalizing snapshot & updating archive...");
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        report?: ReportDetailItem;
        deduplicated?: boolean;
      };

      if (!res.ok || !payload.report) {
        throw new Error(payload.error || "Failed to generate report.");
      }

      toast.success(
        payload.deduplicated
          ? `Returned existing snapshot ${payload.report.reportNumber} (duplicate prevented).`
          : `Report ${payload.report.reportNumber} v${payload.report.version} generated.`
      );
      onCreated(payload.report);
      resetForm();
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Report generation failed.";
      setErrors((prev) => ({ ...prev, submit: msg }));
      toast.error(msg);
    } finally {
      setSubmitStage("");
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleRequestClose}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[88dvh] w-full max-w-[calc(100vw-32px)] flex-col gap-0 overflow-hidden rounded-[16px] border-2 border-zinc-800/90 bg-[#121215] p-0 text-zinc-100 ring-0 shadow-[0_24px_64px_rgba(0,0,0,0.65)] duration-200 sm:max-w-[700px] motion-reduce:animate-none motion-reduce:transition-none"
      >
        {/* A. Fixed Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b-2 border-zinc-800/80 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle className="font-heading text-[20px] leading-snug font-semibold tracking-[-0.015em] text-zinc-100">
              Generate Report
            </DialogTitle>
            <DialogDescription className="text-[13.5px] leading-relaxed text-zinc-400">
              Configure the report using authorized investigation records.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={submitting}
            onClick={() => handleRequestClose(false)}
            aria-label="Close dialog"
            className="size-8 shrink-0 rounded-[8px] text-zinc-400 transition-colors duration-150 hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#665AEF]/30 cursor-pointer"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* B + C. Flex Column Form: Scrollable Middle + Fixed Footer */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-5 py-5 sm:px-6">
            <div className="flex flex-col gap-6 pb-2">
              {liveUpdateBanner && (
                <div className="flex items-center justify-between gap-2 rounded-[9px] border-2 border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0 text-amber-400" />
                    <span>
                      Live record counts refreshed after a database update.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLiveUpdateBanner(false)}
                    className="text-amber-300 hover:text-amber-100 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Group 1: Report Details */}
              <section
                aria-labelledby="rpt-details-heading"
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-0.5">
                  <h3
                    id="rpt-details-heading"
                    className="font-heading text-[15px] font-semibold tracking-[-0.01em] text-zinc-100"
                  >
                    Report Details
                  </h3>
                  <p className="text-[12.5px] text-zinc-400">
                    Identify the record, classification, and reporting window.
                  </p>
                </div>

                {/* Row 1: Report Title */}
                <Field
                  data-invalid={Boolean(errors.title) || undefined}
                  className="gap-1.5"
                >
                  <FieldLabel
                    htmlFor="rpt-title"
                    className="text-[13.5px] font-medium text-zinc-200"
                  >
                    Report Title
                  </FieldLabel>
                  <Input
                    ref={titleInputRef}
                    id="rpt-title"
                    value={title}
                    onChange={(e) => {
                      bumpDraftKey();
                      setTitle(e.target.value);
                      if (confirmDiscard) setConfirmDiscard(false);
                      if (errors.title && e.target.value.trim().length >= 3) {
                        setErrors((prev) => ({ ...prev, title: "" }));
                      }
                    }}
                    placeholder="e.g. Downtown Robbery Investigation"
                    aria-invalid={Boolean(errors.title)}
                    className={CONTROL_SURFACE_CLASS}
                  />
                  {errors.title && (
                    <FieldError className="text-[12.5px] text-rose-400">
                      {errors.title}
                    </FieldError>
                  )}
                </Field>

                {/* Row 2: Report Type & Confidentiality Level (50/50) */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field className="gap-1.5">
                    <FieldLabel className="text-[13.5px] font-medium text-zinc-200">
                      Report Type
                    </FieldLabel>
                    <DropdownMenu
                      open={typeMenuOpen}
                      onOpenChange={setTypeMenuOpen}
                    >
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              CONTROL_SURFACE_CLASS,
                              "w-full justify-between px-3 font-normal cursor-pointer"
                            )}
                          />
                        }
                      >
                        <span className="truncate text-zinc-100">
                          {REPORT_TYPE_FULL_LABEL[type]}
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-zinc-400 transition-transform duration-150",
                            typeMenuOpen && "rotate-180"
                          )}
                        />
                      </DropdownMenuTrigger>
                      <AnimatePresence>
                        {typeMenuOpen && (
                          <DropdownMenuContent
                            align="start"
                            sideOffset={6}
                            className="w-[var(--anchor-width)] min-w-[220px] overflow-hidden rounded-xl border-2 border-zinc-800 bg-[#141418]/95 p-1 text-zinc-100 shadow-xl backdrop-blur-xl"
                          >
                            <DropdownMenuGroup
                              className="space-y-0.5"
                              onPointerLeave={() => setHoveredType(null)}
                            >
                              {REPORT_TYPES.map((t) => (
                                <DropdownMenuItem
                                  key={t}
                                  onPointerEnter={() => setHoveredType(t)}
                                  onClick={() => {
                                    handleTypeChange(t);
                                    setTypeMenuOpen(false);
                                  }}
                                  className="relative z-0 group flex cursor-pointer items-center justify-between gap-2 rounded-md bg-transparent! px-2.5 py-2 text-[13.5px] font-medium transition-colors duration-150 hover:text-zinc-50 focus:text-zinc-50"
                                >
                                  {hoveredType === t && (
                                    <motion.div
                                      layoutId="gen-rpt-type-hover"
                                      className="absolute inset-0 z-[-1] rounded-md bg-zinc-800/80"
                                      transition={HOVER_SPRING}
                                    />
                                  )}
                                  <span
                                    className={cn(
                                      type === t && "text-[#c4b8ff]"
                                    )}
                                  >
                                    {REPORT_TYPE_FULL_LABEL[t]}
                                  </span>
                                  {type === t && (
                                    <Check className="size-3.5 shrink-0 text-[#665AEF]" />
                                  )}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        )}
                      </AnimatePresence>
                    </DropdownMenu>
                  </Field>

                  <Field
                    data-invalid={Boolean(errors.classification) || undefined}
                    className="gap-1.5"
                  >
                    <FieldLabel className="text-[13.5px] font-medium text-zinc-200">
                      Confidentiality Level
                    </FieldLabel>
                    <DropdownMenu
                      open={classMenuOpen}
                      onOpenChange={setClassMenuOpen}
                    >
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              CONTROL_SURFACE_CLASS,
                              "w-full justify-between px-3 font-normal cursor-pointer"
                            )}
                          />
                        }
                      >
                        <span className="truncate text-zinc-100">
                          {CLASSIFICATION_LABEL[classification]}
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-zinc-400 transition-transform duration-150",
                            classMenuOpen && "rotate-180"
                          )}
                        />
                      </DropdownMenuTrigger>
                      <AnimatePresence>
                        {classMenuOpen && (
                          <DropdownMenuContent
                            align="start"
                            sideOffset={6}
                            className="w-[var(--anchor-width)] min-w-[230px] overflow-hidden rounded-xl border-2 border-zinc-800 bg-[#141418]/95 p-1 text-zinc-100 shadow-xl backdrop-blur-xl"
                          >
                            <DropdownMenuGroup
                              className="space-y-0.5"
                              onPointerLeave={() => setHoveredClass(null)}
                            >
                              {REPORT_CLASSIFICATIONS.map((c) => {
                                const roleAllowed = canAccessClassification(
                                  userRole,
                                  c
                                );
                                const meetsMin =
                                  !minRequiredClassification ||
                                  CLASSIFICATION_RANK[c] >=
                                    CLASSIFICATION_RANK[minRequiredClassification];
                                const disabled = !roleAllowed || !meetsMin;
                                return (
                                  <DropdownMenuItem
                                    key={c}
                                    disabled={disabled}
                                    onPointerEnter={() =>
                                      !disabled && setHoveredClass(c)
                                    }
                                    onClick={() => {
                                      if (disabled) return;
                                      bumpDraftKey();
                                      setClassification(c);
                                      setErrors((prev) => ({
                                        ...prev,
                                        classification: "",
                                      }));
                                      setClassMenuOpen(false);
                                    }}
                                    className={cn(
                                      "relative z-0 group flex items-center justify-between gap-2 rounded-md bg-transparent! px-2.5 py-2 text-[13.5px] font-medium transition-colors duration-150",
                                      disabled
                                        ? "cursor-not-allowed opacity-45"
                                        : "cursor-pointer hover:text-zinc-50 focus:text-zinc-50"
                                    )}
                                  >
                                    {hoveredClass === c && !disabled && (
                                      <motion.div
                                        layoutId="gen-rpt-class-hover"
                                        className="absolute inset-0 z-[-1] rounded-md bg-zinc-800/80"
                                        transition={HOVER_SPRING}
                                      />
                                    )}
                                    <span
                                      className={cn(
                                        classification === c && "text-[#c4b8ff]"
                                      )}
                                    >
                                      {CLASSIFICATION_LABEL[c]}
                                    </span>
                                    {classification === c ? (
                                      <Check className="size-3.5 shrink-0 text-[#665AEF]" />
                                    ) : !roleAllowed ? (
                                      <span className="text-[10px] text-zinc-500">
                                        Role limit
                                      </span>
                                    ) : !meetsMin ? (
                                      <span className="text-[10px] text-amber-400/80">
                                        Below min
                                      </span>
                                    ) : null}
                                  </DropdownMenuItem>
                                );
                              })}
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        )}
                      </AnimatePresence>
                    </DropdownMenu>
                    {errors.classification && (
                      <FieldError className="text-[12px] text-rose-400">
                        {errors.classification}
                      </FieldError>
                    )}
                    {recordSummary?.hasProtectedWitness && (
                      <p className="text-[11.5px] text-amber-400/90">
                        Protected witness present — minimum Confidential required.
                      </p>
                    )}
                  </Field>
                </div>

                {/* Row 3: Related Record Searchable Combobox */}
                <Field
                  data-invalid={Boolean(errors.record) || undefined}
                  className="gap-1.5"
                >
                  <FieldLabel className="text-[13.5px] font-medium text-zinc-200">
                    Related Record
                  </FieldLabel>
                  <Popover open={recordOpen} onOpenChange={setRecordOpen}>
                    <div className="relative">
                      <PopoverTrigger
                        ref={recordTriggerRef}
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            role="combobox"
                            aria-expanded={recordOpen}
                            aria-invalid={Boolean(errors.record)}
                            className={cn(
                              CONTROL_SURFACE_CLASS,
                              "w-full justify-between gap-2 px-3 font-normal cursor-pointer",
                              relatedRecordLabel && "pr-16"
                            )}
                          />
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Search className="size-4 shrink-0 text-zinc-500" />
                          <span
                            className={cn(
                              "truncate",
                              relatedRecordLabel
                                ? "text-zinc-100"
                                : "text-zinc-500"
                            )}
                          >
                            {relatedRecordLabel ||
                              (type === "SUSPECT_PROFILE"
                                ? "Search authorized suspect profile..."
                                : type === "CASE_REPORT" ||
                                  type === "EVIDENCE_REPORT"
                                ? "Search authorized case file..."
                                : "All authorized records (optional)")}
                          </span>
                        </span>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-zinc-400 transition-transform duration-150",
                            recordOpen && "rotate-180"
                          )}
                        />
                      </PopoverTrigger>
                      {relatedRecordLabel && (
                        <button
                          type="button"
                          aria-label="Clear selected record"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearRecord();
                          }}
                          className="absolute top-1/2 right-9 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    <PopoverContent
                      align="start"
                      collisionPadding={16}
                      sideOffset={6}
                      className="w-[var(--anchor-width)] min-w-[260px] rounded-xl border-2 border-zinc-800 bg-[#141418]/95 p-2 text-zinc-100 shadow-xl backdrop-blur-xl"
                    >
                      <div className="flex items-center gap-2 border-b-2 border-zinc-800/80 px-1 pb-2">
                        <Search className="size-3.5 shrink-0 text-zinc-500" />
                        <Input
                          ref={recordSearchRef}
                          value={recordSearch}
                          onChange={(e) => {
                            setRecordPage(1);
                            setRecordSearch(e.target.value);
                          }}
                          onKeyDown={handleRecordKeyDown}
                          placeholder="Search by ID, case #, evidence, officer..."
                          className="h-8 border-0 bg-transparent dark:bg-transparent px-0 text-[13px] text-zinc-100 placeholder:text-zinc-500 shadow-none focus-visible:ring-0"
                        />
                      </div>
                      <div
                        role="listbox"
                        className="custom-scrollbar mt-1.5 flex max-h-56 flex-col gap-0.5 overflow-y-auto"
                      >
                        {recordError ? (
                          <p className="py-5 text-center text-xs text-rose-400">
                            {recordError}
                          </p>
                        ) : loadingRecords && recordPage === 1 ? (
                          <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
                            <Loader2 className="size-3.5 animate-spin text-[#665AEF]" />
                            Searching authorized records...
                          </div>
                        ) : recordOptions.length === 0 ? (
                          <p className="py-6 text-center text-xs text-zinc-400">
                            No matching authorized records found.
                          </p>
                        ) : (
                          <>
                            {recordOptions.map((opt, idx) => {
                              const isSelected = relatedRecordId === opt.id;
                              const isHighlighted = idx === activeOptionIdx;
                              return (
                                <button
                                  key={`${opt.kind}-${opt.id}`}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onPointerEnter={() => setActiveOptionIdx(idx)}
                                  onClick={() => selectRecord(opt)}
                                  className={cn(
                                    "flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors duration-100 cursor-pointer",
                                    isHighlighted
                                      ? "bg-zinc-800/80"
                                      : "hover:bg-zinc-800/50"
                                  )}
                                >
                                  <div className="flex min-w-0 flex-col gap-0.5">
                                    <span
                                      className={cn(
                                        "truncate text-[13px] font-medium",
                                        isSelected
                                          ? "text-[#c4b8ff]"
                                          : "text-zinc-100"
                                      )}
                                    >
                                      {opt.label}
                                    </span>
                                    <span className="truncate text-[11.5px] text-zinc-400">
                                      {opt.subtitle}
                                    </span>
                                  </div>
                                  {isSelected && (
                                    <Check className="size-3.5 shrink-0 text-[#665AEF]" />
                                  )}
                                </button>
                              );
                            })}
                            {hasMoreRecords && (
                              <button
                                type="button"
                                disabled={loadingRecords}
                                onClick={() => setRecordPage((p) => p + 1)}
                                className="mt-1 rounded-md border border-zinc-800 py-1.5 text-center text-xs text-[#a594fd] hover:bg-zinc-800/60 cursor-pointer"
                              >
                                {loadingRecords ? "Loading..." : "Load more records"}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                  {errors.record && (
                    <FieldError className="text-[12.5px] text-rose-400">
                      {errors.record}
                    </FieldError>
                  )}
                </Field>

                {/* Row 4: Date Range (Optional) */}
                <Field
                  data-invalid={Boolean(errors.dateRange) || undefined}
                  className="gap-1.5"
                >
                  <FieldLabel className="text-[13.5px] font-medium text-zinc-200">
                    Date Range{" "}
                    <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                    <div className="relative">
                      <PopoverTrigger
                        ref={dateTriggerRef}
                        render={
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              CONTROL_SURFACE_CLASS,
                              "w-full justify-start gap-2.5 px-3 font-normal cursor-pointer",
                              dateRange?.from && "pr-10"
                            )}
                          />
                        }
                      >
                        <CalendarIcon className="size-4 shrink-0 text-zinc-500" />
                        <span
                          className={cn(
                            "truncate",
                            dateRange?.from ? "text-zinc-100" : "text-zinc-500"
                          )}
                        >
                          {dateRange?.from && dateRange?.to
                            ? `${format(dateRange.from, "MMM d, yyyy")} – ${format(
                                dateRange.to,
                                "MMM d, yyyy"
                              )}`
                            : dateRange?.from
                            ? format(dateRange.from, "MMM d, yyyy")
                            : "All authorized dates"}
                        </span>
                      </PopoverTrigger>
                      {dateRange?.from && (
                        <button
                          type="button"
                          aria-label="Clear date range"
                          onClick={(e) => {
                            e.stopPropagation();
                            bumpDraftKey();
                            setDateRange(undefined);
                            if (errors.dateRange) {
                              setErrors((prev) => ({ ...prev, dateRange: "" }));
                            }
                          }}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                    <PopoverContent
                      align="start"
                      collisionPadding={16}
                      sideOffset={6}
                      className="w-auto rounded-xl border-2 border-zinc-800 bg-[#141418]/95 p-3 text-zinc-100 shadow-xl backdrop-blur-xl"
                    >
                      <div className="flex flex-col gap-2">
                        <Calendar
                          mode="range"
                          selected={dateRange}
                          onSelect={(next) => {
                            bumpDraftKey();
                            setDateRange(next);
                            if (errors.dateRange) {
                              setErrors((prev) => ({ ...prev, dateRange: "" }));
                            }
                          }}
                          numberOfMonths={1}
                          disabled={{ after: new Date() }}
                        />
                        <div className="flex items-center justify-between border-t-2 border-zinc-800/80 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              bumpDraftKey();
                              setDateRange(undefined);
                            }}
                            className="text-xs text-zinc-400 transition-colors hover:text-zinc-100 cursor-pointer"
                          >
                            Reset range
                          </button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setCalendarOpen(false)}
                            className="h-7 rounded-md bg-[#665AEF] px-3 text-xs font-medium text-white hover:bg-[#5749DF] cursor-pointer"
                          >
                            Done
                          </Button>
                        </div>
                      </div>
                    </PopoverContent>
                  </Popover>
                  {errors.dateRange && (
                    <FieldError className="text-[12.5px] text-rose-400">
                      {errors.dateRange}
                    </FieldError>
                  )}
                </Field>
              </section>

              {/* Group 2: Report Sections with live DB counts */}
              <FieldSet
                ref={sectionsRef}
                className="gap-3.5 border-t-2 border-zinc-800/70 pt-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <FieldLegend
                      variant="legend"
                      className="mb-0 font-heading text-[15px] font-semibold tracking-[-0.01em] text-zinc-100"
                    >
                      Include Sections
                    </FieldLegend>
                    <p className="text-[12.5px] text-zinc-400">
                      {loadingSummary
                        ? "Counting live database records..."
                        : "Verified records, witness accounts, and AI-assisted findings are clearly tagged."}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-zinc-400 tabular-nums">
                      {selectedRelevantCount} of {relevantSections.length} selected
                    </span>
                    <span className="text-zinc-700" aria-hidden="true">
                      •
                    </span>
                    {selectedRelevantCount < relevantSections.length ? (
                      <button
                        type="button"
                        onClick={handleSelectAllSections}
                        className="font-medium text-[#a594fd] transition-colors hover:text-[#c4b8ff] cursor-pointer"
                      >
                        Select all
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleClearOptionalSections}
                        className="font-medium text-zinc-400 transition-colors hover:text-zinc-100 cursor-pointer"
                      >
                        Keep required
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {relevantSections.map((sec) => {
                    const checked = includedSections.includes(sec.id);
                    const liveCount = recordSummary?.counts[sec.id];
                    const hasCount = typeof liveCount === "number";
                    return (
                      <Label
                        key={sec.id}
                        htmlFor={`sec-${sec.id}`}
                        className={cn(
                          "group flex h-full items-start gap-3 rounded-[9px] border-2 px-3.5 py-3 font-normal transition-[background-color,border-color] duration-150",
                          sec.mandatory ? "cursor-default" : "cursor-pointer",
                          checked
                            ? "border-[#665AEF]/60 bg-[#665AEF]/[0.09] hover:border-[#665AEF]/80 hover:bg-[#665AEF]/[0.13]"
                            : "border-zinc-800/90 bg-zinc-900/45 hover:border-zinc-700 hover:bg-zinc-900/80"
                        )}
                      >
                        <Checkbox
                          id={`sec-${sec.id}`}
                          checked={checked}
                          disabled={sec.mandatory}
                          onCheckedChange={(val) =>
                            toggleSection(sec.id, Boolean(val))
                          }
                          className="mt-0.5 size-4 rounded-[4px] border-zinc-600 bg-transparent transition-colors duration-150 data-checked:border-[#665AEF] data-checked:bg-[#665AEF] data-checked:text-white dark:bg-transparent dark:data-checked:bg-[#665AEF]"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13.5px] leading-snug font-medium text-zinc-100">
                              {sec.label}
                            </span>
                            {sec.mandatory ? (
                              <span className="shrink-0 rounded border border-zinc-700/80 bg-zinc-800/70 px-1.5 text-[10px] font-medium text-zinc-300">
                                Required
                              </span>
                            ) : hasCount ? (
                              <span
                                className={cn(
                                  "shrink-0 rounded px-1.5 text-[10.5px] font-medium tabular-nums",
                                  liveCount > 0
                                    ? "bg-emerald-500/12 text-emerald-400"
                                    : "bg-zinc-800/70 text-zinc-500"
                                )}
                              >
                                {liveCount === 0
                                  ? "0 records"
                                  : `${liveCount} ${
                                      liveCount === 1 ? "record" : "records"
                                    }`}
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[12.5px] leading-[1.45] text-zinc-400">
                            {sec.description}
                          </span>
                        </div>
                      </Label>
                    );
                  })}
                </div>

                {errors.sections && (
                  <FieldError className="text-[12.5px] text-rose-400">
                    {errors.sections}
                  </FieldError>
                )}
              </FieldSet>

              {/* Group 3: Output Format & Optional Notes */}
              <section className="flex flex-col gap-5 border-t-2 border-zinc-800/70 pt-5">
                <FieldSet className="gap-0">
                  <FieldLegend
                    variant="label"
                    className="mb-2.5 text-[13.5px] font-medium text-zinc-200"
                  >
                    Export Format
                  </FieldLegend>
                  <RadioGroup
                    value={exportFormat}
                    onValueChange={(v) => {
                      if (!v) return;
                      bumpDraftKey();
                      setExportFormat(v as ForensicReportFormat);
                    }}
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                  >
                    {REPORT_FORMATS.map((fmt) => {
                      const isSelected = exportFormat === fmt;
                      return (
                        <Label
                          key={fmt}
                          htmlFor={`fmt-${fmt}`}
                          className={cn(
                            "flex items-center gap-2.5 rounded-[9px] border-2 px-3.5 py-2.5 transition-[background-color,border-color] duration-150 cursor-pointer",
                            isSelected
                              ? "border-[#665AEF]/60 bg-[#665AEF]/[0.09] text-zinc-100"
                              : "border-zinc-800/90 bg-zinc-900/45 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/80"
                          )}
                        >
                          <RadioGroupItem
                            id={`fmt-${fmt}`}
                            value={fmt}
                            className="border-zinc-600 data-checked:border-[#665AEF] data-checked:bg-[#665AEF]/15"
                          />
                          <div className="flex min-w-0 flex-col">
                            <span className="text-[13.5px] leading-tight font-medium text-zinc-100">
                              {fmt}
                            </span>
                            <span className="text-[11.5px] text-zinc-400">
                              {FORMAT_SUBTITLE[fmt]}
                            </span>
                          </div>
                        </Label>
                      );
                    })}
                  </RadioGroup>
                </FieldSet>

                <Field className="gap-1.5">
                  <FieldLabel
                    htmlFor="rpt-notes"
                    className="text-[13.5px] font-medium text-zinc-200"
                  >
                    Additional Notes{" "}
                    <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Textarea
                    id="rpt-notes"
                    value={notes}
                    onChange={(e) => {
                      bumpDraftKey();
                      setNotes(e.target.value);
                      if (confirmDiscard) setConfirmDiscard(false);
                    }}
                    placeholder="Optional contextual notes or instructions for reviewers..."
                    rows={3}
                    className="min-h-[84px] resize-y rounded-[8px] border-2 border-zinc-800 bg-zinc-900/65 dark:bg-zinc-900/65 px-3 py-2.5 text-[14px] text-zinc-100 placeholder:text-zinc-500 transition-[background-color,border-color,box-shadow] duration-150 hover:border-zinc-700 hover:bg-zinc-900/90 focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20"
                  />
                </Field>
              </section>

              {errors.submit && (
                <FieldError className="rounded-[8px] border-2 border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[13px] text-rose-300">
                  {errors.submit}
                </FieldError>
              )}

              {submitting && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2.5 rounded-[9px] border-2 border-[#665AEF]/40 bg-[#665AEF]/10 px-3.5 py-3 text-xs text-zinc-200"
                >
                  <Loader2 className="size-4 shrink-0 animate-spin text-[#a594fd]" />
                  <span>{submitStage || `Rendering ${exportFormat}...`}</span>
                </div>
              )}
            </div>
          </div>

          {/* C. Fixed Footer */}
          <div className="flex shrink-0 flex-col gap-3 border-t-2 border-zinc-800/80 bg-[#0F0F13] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
            {confirmDiscard ? (
              <div className="flex flex-1 flex-wrap items-center justify-between gap-3 text-[13px]">
                <span className="text-zinc-300">
                  Discard this unsaved report draft?
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setConfirmDiscard(false)}
                    className="h-9 rounded-[8px] px-3.5 text-[13px] font-medium text-zinc-300 hover:bg-zinc-800/70 hover:text-zinc-100 cursor-pointer"
                  >
                    Keep editing
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={handleForceDiscard}
                    className="h-9 rounded-[8px] px-3.5 text-[13px] font-medium cursor-pointer"
                  >
                    Discard
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <span className="text-[12.5px] text-zinc-500 tabular-nums">
                  {selectedRelevantCount} section
                  {selectedRelevantCount === 1 ? "" : "s"} · {exportFormat}
                </span>
                <div className="flex items-center justify-end gap-2.5">
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => handleRequestClose(false)}
                    className="h-[38px] rounded-[8px] border-2 border-zinc-800 bg-transparent px-4 text-[13.5px] font-medium text-zinc-300 transition-colors duration-150 hover:bg-zinc-800/60 hover:text-zinc-100 cursor-pointer"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="h-[38px] gap-2 rounded-[8px] border-2 border-[#665AEF] bg-[#665AEF] px-4.5 text-[13.5px] font-medium text-white shadow-sm shadow-[#665AEF]/20 transition-colors duration-150 hover:border-[#5749DF] hover:bg-[#5749DF] active:bg-[#4C3FD1] disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        <span>Generating...</span>
                      </>
                    ) : (
                      <>
                        <FileText className="size-4" />
                        <span>Generate Report</span>
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
