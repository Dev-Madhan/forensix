"use client";

import * as React from "react";
import { motion } from "motion/react";
import {
  CalendarIcon,
  Check,
  ChevronDown,
  Search,
  X,
} from "lucide-react";
import { format, startOfMonth, subDays } from "date-fns";
import type { DateRange } from "react-day-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Shared dark control surface tokens for every Evidence input, select, combobox, and date trigger.
 * Guarantees uniform 40px height, 1px subtle border, elevated dark surface, and purple focus state.
 */
export const EVIDENCE_CONTROL_CLASS =
  "h-10 w-full rounded-[9px] border-2 border-zinc-800 bg-zinc-900/75 dark:bg-zinc-900/75 px-3 text-[13.5px] font-normal text-zinc-100 placeholder:text-zinc-500 transition-[background-color,border-color,box-shadow] duration-150 outline-none hover:border-zinc-700 hover:bg-zinc-900 dark:hover:bg-zinc-900 focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20 data-[popup-open]:border-[#665AEF] data-[popup-open]:ring-2 data-[popup-open]:ring-[#665AEF]/20 disabled:cursor-not-allowed disabled:opacity-50";

export const EVIDENCE_LABEL_CLASS =
  "text-[13px] font-medium text-zinc-200 leading-none";

export interface ControlOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface EvidenceSelectProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: ControlOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Styled dark-theme Select built directly on Base UI / shadcn Select (zero native browser menu).
 */
export function EvidenceSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Select...",
  ariaLabel,
  disabled = false,
  className,
}: EvidenceSelectProps) {
  const selectedLabel = options.find((o) => o.value === value)?.label;

  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          EVIDENCE_CONTROL_CLASS,
          "data-[size=default]:h-10 py-0 pr-2.5 pl-3",
          className
        )}
      >
        <SelectValue
          placeholder={placeholder}
          className={cn("min-w-0 truncate", selectedLabel ? "text-zinc-100" : "text-zinc-500")}
        >
          {selectedLabel ?? placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        sideOffset={6}
        align="start"
        className="w-[var(--anchor-width)] min-w-[var(--anchor-width)]"
      >
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface EvidenceSearchableComboboxProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: ControlOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  disabled?: boolean;
  nested?: boolean;
  className?: string;
}

/**
 * Accessible dark searchable combobox using shadcn Popover + custom keyboard navigation.
 * Ideal for Case and Uploaded By selectors with long lists.
 */
export function EvidenceSearchableCombobox({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No results found.",
  ariaLabel,
  disabled = false,
  nested = true,
  className,
}: EvidenceSearchableComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIdx, setActiveIdx] = React.useState(0);
  const searchRef = React.useRef<HTMLInputElement | null>(null);

  const selected = options.find((o) => o.value === value);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q))
    );
  }, [options, query]);

  React.useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setActiveIdx(0);
    }
  };

  const choose = (opt: ControlOption) => {
    onValueChange(opt.value);
    handleOpenChange(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) setActiveIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIdx((i) => (i - 1 < 0 ? filtered.length - 1 : i - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[activeIdx];
      if (target) choose(target);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      handleOpenChange(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        data-popup-open={open ? "" : undefined}
        render={
          <button
            type="button"
            className={cn(
              EVIDENCE_CONTROL_CLASS,
              "flex items-center justify-between gap-2 text-left cursor-pointer",
              className
            )}
          />
        }
      >
        <span className={cn("min-w-0 truncate", selected ? "text-zinc-100" : "text-zinc-500")}>
          {selected?.label || placeholder}
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-zinc-400 transition-transform duration-150",
            open && "rotate-180"
          )}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        positionerClassName={nested ? "isolate z-[130]" : "isolate z-[105]"}
        className="w-[max(var(--anchor-width),230px)] max-w-[calc(100vw-24px)] rounded-[10px] border-2 border-zinc-800 bg-[#141418]/98 p-0 text-zinc-100 shadow-[0_16px_40px_rgba(0,0,0,0.65)] ring-0 backdrop-blur-xl"
      >
        <motion.div
          initial={{ opacity: 0, y: -4, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col"
        >
          <div className="flex items-center gap-2 border-b-2 border-zinc-800/80 px-2.5 py-2">
            <Search className="size-3.5 shrink-0 text-zinc-500" />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={searchPlaceholder}
              className="h-7 border-0 bg-transparent dark:bg-transparent px-0 text-[13px] text-zinc-100 placeholder:text-zinc-500 shadow-none focus-visible:ring-0"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  setActiveIdx(0);
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          <div
            role="listbox"
            className="custom-scrollbar max-h-[220px] space-y-0.5 overflow-y-auto p-1"
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-zinc-500">
                {emptyText}
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = value === opt.value;
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onPointerEnter={() => setActiveIdx(idx)}
                    onClick={() => choose(opt)}
                    className={cn(
                      "flex min-h-[36px] w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[13.5px] transition-colors duration-100 cursor-pointer",
                      isSelected
                        ? "bg-[#665AEF]/15 text-[#c4b8ff]"
                        : isActive
                        ? "bg-zinc-800/80 text-zinc-50"
                        : "text-zinc-200 hover:bg-zinc-800/70 hover:text-zinc-50"
                    )}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate leading-snug">{opt.label}</span>
                      {opt.subtitle && (
                        <span
                          className={cn(
                            "truncate text-[11px] leading-tight",
                            isSelected ? "text-[#a594fd]/80" : "text-zinc-500"
                          )}
                        >
                          {opt.subtitle}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="size-3.5 shrink-0 text-[#a594fd]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}

interface EvidenceDateRangeFieldProps {
  id?: string;
  value: DateRange | undefined;
  onChange: (next: DateRange | undefined) => void;
  nested?: boolean;
}

const DATE_PRESETS: Array<{ label: string; getRange: () => DateRange }> = [
  {
    label: "Today",
    getRange: () => {
      const d = new Date();
      return { from: d, to: d };
    },
  },
  {
    label: "Yesterday",
    getRange: () => {
      const d = subDays(new Date(), 1);
      return { from: d, to: d };
    },
  },
  {
    label: "Last 7 days",
    getRange: () => ({ from: subDays(new Date(), 6), to: new Date() }),
  },
  {
    label: "Last 30 days",
    getRange: () => ({ from: subDays(new Date(), 29), to: new Date() }),
  },
  {
    label: "This month",
    getRange: () => ({ from: startOfMonth(new Date()), to: new Date() }),
  },
];

/**
 * Unified dark date-range field matching Select/Combobox controls, complete with
 * quick presets and Forensix purple calendar highlights.
 */
export function EvidenceDateRangeField({
  id,
  value,
  onChange,
  nested = true,
}: EvidenceDateRangeFieldProps) {
  const [open, setOpen] = React.useState(false);

  const labelText =
    value?.from && value?.to
      ? format(value.from, "yyyy-MM-dd") === format(value.to, "yyyy-MM-dd")
        ? format(value.from, "MMM d, yyyy")
        : `${format(value.from, "MMM d, yyyy")} – ${format(value.to, "MMM d, yyyy")}`
      : value?.from
      ? format(value.from, "MMM d, yyyy")
      : "Any date";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
        <PopoverTrigger
          id={id}
          data-popup-open={open ? "" : undefined}
          render={
            <button
              type="button"
              className={cn(
                EVIDENCE_CONTROL_CLASS,
                "flex items-center justify-start gap-2.5 text-left cursor-pointer",
                value?.from && "pr-9"
              )}
            />
          }
        >
          <CalendarIcon className="size-4 shrink-0 text-zinc-400" />
          <span
            className={cn(
              "min-w-0 truncate",
              value?.from ? "text-zinc-100" : "text-zinc-400"
            )}
          >
            {labelText}
          </span>
        </PopoverTrigger>
        {value?.from && (
          <button
            type="button"
            aria-label="Clear date range"
            onClick={(e) => {
              e.stopPropagation();
              onChange(undefined);
            }}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        positionerClassName={nested ? "isolate z-[130]" : "isolate z-[105]"}
        className="w-auto max-w-[calc(100vw-24px)] rounded-[12px] border-2 border-zinc-800 bg-[#141418]/98 p-3 text-zinc-100 shadow-[0_16px_40px_rgba(0,0,0,0.65)] ring-0 backdrop-blur-xl"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          {/* Quick Presets */}
          <div className="flex flex-wrap gap-1 border-b-2 border-zinc-800/80 pb-2.5 sm:w-[132px] sm:flex-col sm:border-r-2 sm:border-b-0 sm:pr-2.5 sm:pb-0">
            <span className="hidden px-2 pb-1 text-[11px] font-medium text-zinc-500 uppercase tracking-wider sm:block">
              Quick range
            </span>
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  onChange(preset.getRange());
                  setOpen(false);
                }}
                className="rounded-[6px] px-2.5 py-1.5 text-left text-xs text-zinc-300 transition-colors hover:bg-zinc-800/80 hover:text-zinc-50 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
            {value?.from && (
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className="mt-auto rounded-[6px] px-2.5 py-1.5 text-left text-xs text-zinc-500 transition-colors hover:bg-zinc-800/80 hover:text-zinc-200 cursor-pointer"
              >
                Any date
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Calendar
              mode="range"
              selected={value}
              onSelect={onChange}
              numberOfMonths={1}
              disabled={{ after: new Date() }}
              className="p-0"
              classNames={{
                today: "rounded-md bg-zinc-800/80 text-zinc-100 data-[selected=true]:rounded-none",
                range_start:
                  "relative isolate z-0 rounded-l-md bg-[#665AEF]/25 after:absolute after:inset-y-0 after:right-0 after:w-4 after:bg-[#665AEF]/25",
                range_end:
                  "relative isolate z-0 rounded-r-md bg-[#665AEF]/25 after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-[#665AEF]/25",
              }}
              components={{
                DayButton: (dayProps) => (
                  <Button
                    {...dayProps}
                    variant="ghost"
                    size="icon"
                    data-selected-single={
                      dayProps.modifiers.selected &&
                      !dayProps.modifiers.range_start &&
                      !dayProps.modifiers.range_end &&
                      !dayProps.modifiers.range_middle
                    }
                    data-range-start={dayProps.modifiers.range_start}
                    data-range-end={dayProps.modifiers.range_end}
                    data-range-middle={dayProps.modifiers.range_middle}
                    className={cn(
                      "flex aspect-square size-auto w-full min-w-(--cell-size) items-center justify-center rounded-md border-0 p-0 text-xs font-normal text-zinc-200 hover:bg-zinc-800 hover:text-white data-[selected-single=true]:bg-[#665AEF] data-[selected-single=true]:text-white data-[range-start=true]:bg-[#665AEF] data-[range-start=true]:text-white data-[range-end=true]:bg-[#665AEF] data-[range-end=true]:text-white data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-[#665AEF]/20 data-[range-middle=true]:text-[#d8d0ff]",
                      dayProps.modifiers.outside && "text-zinc-600",
                      dayProps.modifiers.disabled && "opacity-35"
                    )}
                  />
                ),
              }}
            />
            <div className="flex items-center justify-end border-t-2 border-zinc-800/80 pt-2">
              <Button
                type="button"
                size="sm"
                onClick={() => setOpen(false)}
                className="h-7 rounded-[6px] bg-[#665AEF] px-3 text-xs font-medium text-white hover:bg-[#5749DF] cursor-pointer"
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
