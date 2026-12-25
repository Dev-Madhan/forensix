"use client";

import * as React from "react";
import gsap from "gsap";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { BarChart3, CalendarIcon, Check, ChevronDown } from "lucide-react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ReportRangeKey, ReportsOverviewPoint } from "../metadata";
import {
  REPORTS_CONTAINER_VARIANTS,
  REPORTS_LEGEND_ITEM_VARIANTS,
  REPORTS_MOTION_DURATION,
  REPORTS_MOTION_EASE,
  buildRoundedTopBarPath,
  computeIntegerYTicks,
  prefersReducedMotion,
} from "../motion";

const RANGE_OPTIONS: Array<{ value: ReportRangeKey; label: string }> = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "3m", label: "Last 3 months" },
  { value: "6m", label: "Last 6 months" },
  { value: "10m", label: "Last 10 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "custom", label: "Custom range" },
];

type SeriesKey = "generated" | "exported" | "uniqueUsers";

const SERIES_META: Array<{
  key: SeriesKey;
  label: string;
  color: string;
  kind: "bar" | "line";
}> = [
  { key: "generated", label: "Reports Generated", color: "#665AEF", kind: "bar" },
  { key: "exported", label: "Reports Exported", color: "#3B82F6", kind: "bar" },
  { key: "uniqueUsers", label: "Unique Users", color: "#E4E4E7", kind: "line" },
];

const chartConfig = {
  generated: { label: "Reports Generated", color: "#665AEF" },
  exported: { label: "Reports Exported", color: "#3B82F6" },
  uniqueUsers: { label: "Unique Users", color: "#E4E4E7" },
} satisfies ChartConfig;

interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  value?: number | [number, number];
  fill?: string;
  payload?: ReportsOverviewPoint;
}

interface OverviewTooltipProps {
  active?: boolean;
  payload?: Array<{
    dataKey?: string;
    value?: number;
    payload?: ReportsOverviewPoint;
  }>;
  label?: string;
}

function formatTooltipHeading(point?: ReportsOverviewPoint, fallbackLabel?: string): string {
  if (point?.key && /^\d{4}-\d{2}$/.test(point.key)) {
    const [yr, mo] = point.key.split("-").map(Number);
    const d = new Date(yr, (mo || 1) - 1, 1);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
  }
  return fallbackLabel || point?.label || "";
}

function OverviewChartTooltip({ active, payload, label }: OverviewTooltipProps) {
  const reduced = useReducedMotion();
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;
  const heading = formatTooltipHeading(point, label);

  return (
    <motion.div
      key="overview-tooltip"
      initial={reduced ? false : { opacity: 0, scale: 0.98, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{
        duration: REPORTS_MOTION_DURATION.tooltip,
        ease: REPORTS_MOTION_EASE.framer,
      }}
      className="min-w-[210px] rounded-[10px] border border-zinc-700/80 bg-[#141418]/98 px-3.5 py-3 text-xs text-zinc-100 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
    >
      <div className="mb-2.5 text-[12px] font-semibold tracking-tight text-zinc-100">
        {heading}
      </div>
      <div className="flex flex-col gap-2">
        {SERIES_META.map((series) => {
          const val = point ? point[series.key] : 0;
          return (
            <div
              key={series.key}
              className="flex items-center justify-between gap-6 leading-none"
            >
              <span className="flex items-center gap-2 text-zinc-400">
                <span
                  aria-hidden="true"
                  className={cn(
                    "shrink-0",
                    series.kind === "bar"
                      ? "size-2 rounded-full"
                      : "size-2 rounded-full border-[1.5px] border-[#E4E4E7] bg-[#141418]"
                  )}
                  style={
                    series.kind === "bar"
                      ? { backgroundColor: series.color }
                      : undefined
                  }
                />
                {series.label}
              </span>
              <span className="font-medium text-zinc-100 tabular-nums">
                {typeof val === "number" ? val.toLocaleString() : "0"}
              </span>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}

interface ReportsOverviewChartProps {
  data: ReportsOverviewPoint[];
  range: ReportRangeKey;
  description: string;
  isLoading?: boolean;
  customRange?: DateRange;
  onRangeChange: (nextRange: ReportRangeKey, custom?: DateRange) => void;
}

export function ReportsOverviewChart({
  data,
  range,
  description,
  isLoading = false,
  customRange,
  onRangeChange,
}: ReportsOverviewChartProps) {
  const reducedMotion = useReducedMotion();
  const [rangeOpen, setRangeOpen] = React.useState(false);
  const [hoveredOption, setHoveredOption] = React.useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = React.useState(false);
  const [draftRange, setDraftRange] = React.useState<DateRange | undefined>(customRange);
  const [activeSeries, setActiveSeries] = React.useState<SeriesKey | null>(null);
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null);

  const chartRootRef = React.useRef<HTMLDivElement | null>(null);
  const hasPlayedEntranceRef = React.useRef(false);
  const prevBarHeightsRef = React.useRef<Map<string, number>>(new Map());
  const prevDataSigRef = React.useRef<string>("");
  const prevAxisSigRef = React.useRef<string>("");
  const timelineRef = React.useRef<gsap.core.Timeline | null>(null);

  const selectedLabel =
    range === "custom" && customRange?.from && customRange?.to
      ? `${format(customRange.from, "MMM d")} – ${format(customRange.to, "MMM d")}`
      : RANGE_OPTIONS.find((r) => r.value === range)?.label || "Last 10 months";

  const hasActivity = React.useMemo(
    () => data.some((d) => d.generated > 0 || d.exported > 0 || d.uniqueUsers > 0),
    [data]
  );

  // Integer Y-axis ticks (always includes 1 for single-report datasets)
  const { yDomainMax, yTicks } = React.useMemo(() => {
    const peak = Math.max(
      ...data.map((d) => Math.max(d.generated, d.exported, d.uniqueUsers)),
      0
    );
    return computeIntegerYTicks(peak);
  }, [data]);

  const dataSignature = React.useMemo(
    () => data.map((d) => `${d.key}:${d.generated}:${d.exported}:${d.uniqueUsers}`).join("|"),
    [data]
  );
  const axisSignature = React.useMemo(() => data.map((d) => d.key).join("|"), [data]);

  // Coordinated GSAP Entrance & Smooth Data/Filter Transitions
  React.useEffect(() => {
    const container = chartRootRef.current;
    if (!container || data.length === 0) return;

    const skipMotion = reducedMotion || prefersReducedMotion();
    if (prevDataSigRef.current === dataSignature && hasPlayedEntranceRef.current) {
      return;
    }

    const isInitial = !hasPlayedEntranceRef.current;
    const isAxisCompatible = prevAxisSigRef.current === axisSignature;

    // Cancel any unfinished timeline immediately to handle rapid updates
    timelineRef.current?.kill();

    const ctx = gsap.context(() => {
      const raf = requestAnimationFrame(() => {
        const bars = Array.from(
          container.querySelectorAll<SVGPathElement>("path[data-overview-bar]")
        );
        const linePath = container.querySelector<SVGPathElement>(
          ".recharts-line-curve"
        );
        const dots = Array.from(
          container.querySelectorAll<SVGCircleElement>("circle[data-overview-dot]")
        );
        const axisTicks = Array.from(
          container.querySelectorAll<SVGTextElement>(
            ".recharts-xAxis .recharts-cartesian-axis-tick-value"
          )
        );
        const yTicksEls = Array.from(
          container.querySelectorAll<SVGTextElement>(
            ".recharts-yAxis .recharts-cartesian-axis-tick-value"
          )
        );
        const gridLines = Array.from(
          container.querySelectorAll<SVGLineElement>(
            ".recharts-cartesian-grid-horizontal line"
          )
        );

        const nextHeights = new Map<string, number>();
        for (const bar of bars) {
          const id = bar.dataset.barId || "";
          const h = Number(bar.dataset.targetH || "0");
          nextHeights.set(id, h);
        }

        // Reduced motion: snap straight to exact final geometry
        if (skipMotion) {
          for (const bar of bars) {
            const x = Number(bar.dataset.x || "0");
            const base = Number(bar.dataset.baseline || "0");
            const w = Number(bar.dataset.w || "0");
            const h = Number(bar.dataset.targetH || "0");
            bar.setAttribute("d", buildRoundedTopBarPath(x, base, w, h, 5));
          }
          if (linePath) {
            linePath.style.strokeDasharray = "";
            linePath.style.strokeDashoffset = "";
            linePath.style.opacity = "1";
          }
          for (const dot of dots) {
            dot.style.opacity = "1";
            dot.style.transform = "scale(1)";
          }
          gsap.set([...axisTicks, ...yTicksEls, ...gridLines], { opacity: 1 });
          prevBarHeightsRef.current = nextHeights;
          prevDataSigRef.current = dataSignature;
          prevAxisSigRef.current = axisSignature;
          hasPlayedEntranceRef.current = true;
          return;
        }

        const tl = gsap.timeline();
        timelineRef.current = tl;

        if (isInitial) {
          // Step 1: subtle reveal of grid & axis labels
          if (gridLines.length) {
            gsap.set(gridLines, { opacity: 0 });
            tl.to(
              gridLines,
              {
                opacity: 1,
                duration: 0.3,
                ease: REPORTS_MOTION_EASE.gsapOut,
                stagger: 0.03,
              },
              0
            );
          }
          if (yTicksEls.length) {
            gsap.set(yTicksEls, { opacity: 0 });
            tl.to(
              yTicksEls,
              { opacity: 1, duration: 0.3, ease: REPORTS_MOTION_EASE.gsapOut },
              0.04
            );
          }
          if (axisTicks.length) {
            gsap.set(axisTicks, { opacity: 0 });
            tl.to(
              axisTicks,
              {
                opacity: 1,
                duration: 0.28,
                ease: REPORTS_MOTION_EASE.gsapOut,
                stagger: Math.min(0.03, 0.25 / axisTicks.length),
              },
              0.06
            );
          }

          // Step 2: grow only non-zero bars from baseline keeping crisp rounded tops
          const generatedBars = bars.filter((b) => b.dataset.series === "generated");
          const exportedBars = bars.filter((b) => b.dataset.series === "exported");

          const scheduleBarGrowth = (list: SVGPathElement[], startTime: number) => {
            list.forEach((bar, idx) => {
              const x = Number(bar.dataset.x || "0");
              const base = Number(bar.dataset.baseline || "0");
              const w = Number(bar.dataset.w || "0");
              const targetH = Number(bar.dataset.targetH || "0");
              if (targetH <= 0) return;

              const proxy = { h: 0 };
              bar.setAttribute("d", buildRoundedTopBarPath(x, base, w, 0, 5));
              tl.to(
                proxy,
                {
                  h: targetH,
                  duration: REPORTS_MOTION_DURATION.barGrowth,
                  ease: REPORTS_MOTION_EASE.gsapStrongOut,
                  onUpdate: () => {
                    bar.setAttribute(
                      "d",
                      buildRoundedTopBarPath(x, base, w, proxy.h, 5)
                    );
                  },
                },
                startTime + idx * 0.04
              );
            });
          };

          scheduleBarGrowth(generatedBars, 0.14);
          scheduleBarGrowth(exportedBars, 0.22);

          // Step 3: draw Unique Users line from left to right using real SVG path length
          if (linePath && typeof linePath.getTotalLength === "function") {
            const len = linePath.getTotalLength();
            if (len > 0) {
              linePath.style.strokeDasharray = `${len}`;
              linePath.style.strokeDashoffset = `${len}`;
              linePath.style.opacity = "1";
              tl.to(
                linePath,
                {
                  strokeDashoffset: 0,
                  duration: REPORTS_MOTION_DURATION.lineDraw,
                  ease: REPORTS_MOTION_EASE.gsapInOut,
                  onComplete: () => {
                    linePath.style.strokeDasharray = "";
                    linePath.style.strokeDashoffset = "";
                  },
                },
                0.24
              );
            }
          }

          // Step 4: reveal data points sequentially synchronized with line draw
          if (dots.length) {
            dots.forEach((dot, idx) => {
              dot.style.transformBox = "fill-box";
              dot.style.transformOrigin = "center";
              gsap.set(dot, { opacity: 0, scale: 0.7 });
              const ratio = dots.length > 1 ? idx / (dots.length - 1) : 1;
              tl.to(
                dot,
                {
                  opacity: 1,
                  scale: 1,
                  duration: 0.2,
                  ease: REPORTS_MOTION_EASE.gsapOut,
                },
                0.28 + ratio * (REPORTS_MOTION_DURATION.lineDraw * 0.85)
              );
            });
          }
        } else {
          // Subsequent filter change or live real-time update (no replay of full entrance!)
          const duration = REPORTS_MOTION_DURATION.dataTransition;
          for (const bar of bars) {
            const id = bar.dataset.barId || "";
            const x = Number(bar.dataset.x || "0");
            const base = Number(bar.dataset.baseline || "0");
            const w = Number(bar.dataset.w || "0");
            const targetH = Number(bar.dataset.targetH || "0");
            const startH = isAxisCompatible ? (prevBarHeightsRef.current.get(id) ?? 0) : 0;

            const proxy = { h: startH };
            bar.setAttribute("d", buildRoundedTopBarPath(x, base, w, startH, 5));
            tl.to(
              proxy,
              {
                h: targetH,
                duration,
                ease: REPORTS_MOTION_EASE.gsapStrongOut,
                onUpdate: () => {
                  bar.setAttribute("d", buildRoundedTopBarPath(x, base, w, proxy.h, 5));
                },
              },
              0
            );
          }

          if (linePath) {
            linePath.style.strokeDasharray = "";
            linePath.style.strokeDashoffset = "";
            if (!isAxisCompatible) {
              // Crossfade smoothly when reporting period granularity changes
              gsap.fromTo(
                linePath,
                { opacity: 0.15 },
                {
                  opacity: 1,
                  duration: duration * 0.85,
                  ease: REPORTS_MOTION_EASE.gsapOut,
                }
              );
            } else {
              gsap.to(linePath, { opacity: 1, duration: 0.2 });
            }
          }

          for (const dot of dots) {
            dot.style.transformBox = "fill-box";
            dot.style.transformOrigin = "center";
            if (!isAxisCompatible) {
              gsap.fromTo(
                dot,
                { opacity: 0.15, scale: 0.85 },
                {
                  opacity: 1,
                  scale: 1,
                  duration: 0.3,
                  ease: REPORTS_MOTION_EASE.gsapOut,
                }
              );
            } else {
              gsap.to(dot, { opacity: 1, scale: 1, duration: 0.2 });
            }
          }
        }

        prevBarHeightsRef.current = nextHeights;
        prevDataSigRef.current = dataSignature;
        prevAxisSigRef.current = axisSignature;
        hasPlayedEntranceRef.current = true;
      });

      return () => cancelAnimationFrame(raf);
    }, container);

    return () => {
      timelineRef.current?.kill();
      ctx.revert();
    };
  }, [data, dataSignature, axisSignature, reducedMotion]);

  const makeBarShape = React.useCallback(
    (seriesKey: "generated" | "exported", color: string) => {
      const CustomBarShape = (props: BarShapeProps) => {
        const { x = 0, y = 0, width = 0, height = 0, payload } = props;
        const val = payload ? payload[seriesKey] : 0;
        if (!val || val <= 0 || height <= 0 || width <= 0) {
          return <g />;
        }

        const baseline = y + height;
        const barId = `${payload?.key || "pt"}-${seriesKey}`;
        const isDimmed =
          (activeSeries && activeSeries !== seriesKey) ||
          (hoveredKey && hoveredKey !== payload?.key);
        const isFocused =
          activeSeries === seriesKey || hoveredKey === payload?.key;

        return (
          <path
            data-overview-bar="true"
            data-bar-id={barId}
            data-series={seriesKey}
            data-x={x}
            data-baseline={baseline}
            data-w={width}
            data-target-h={height}
            d={buildRoundedTopBarPath(x, baseline, width, height, 5)}
            fill={color}
            style={{
              opacity: isDimmed ? 0.5 : 1,
              filter: isFocused && !isDimmed ? "brightness(1.1)" : undefined,
              transition: "opacity 160ms ease, filter 160ms ease",
            }}
          />
        );
      };
      CustomBarShape.displayName = `OverviewBarShape_${seriesKey}`;
      return CustomBarShape;
    },
    [activeSeries, hoveredKey]
  );

  const generatedBarShape = React.useMemo(
    () => makeBarShape("generated", "#665AEF"),
    [makeBarShape]
  );
  const exportedBarShape = React.useMemo(
    () => makeBarShape("exported", "#3B82F6"),
    [makeBarShape]
  );

  const renderLineDot = React.useCallback(
    (props: { cx?: number; cy?: number; index?: number; payload?: ReportsOverviewPoint }) => {
      const { cx, cy, index, payload } = props;
      if (typeof cx !== "number" || typeof cy !== "number") return <g key={`empty-${index}`} />;
      const isDimmed = activeSeries && activeSeries !== "uniqueUsers";
      const isActivePoint = hoveredKey && hoveredKey === payload?.key;
      return (
        <circle
          key={`dot-${payload?.key ?? index}`}
          data-overview-dot="true"
          cx={cx}
          cy={cy}
          r={isActivePoint ? 4.5 : 3.5}
          fill="#121215"
          stroke={isActivePoint ? "#FFFFFF" : "#E4E4E7"}
          strokeWidth={2}
          style={{
            opacity: isDimmed ? 0.45 : 1,
            transition: "opacity 160ms ease, r 160ms ease",
          }}
        />
      );
    },
    [activeSeries, hoveredKey]
  );

  const renderActiveDot = React.useCallback(
    (props: { cx?: number; cy?: number }) => {
      const { cx, cy } = props;
      if (typeof cx !== "number" || typeof cy !== "number") return <g />;
      return (
        <g>
          <circle cx={cx} cy={cy} r={9} fill="rgba(165, 148, 253, 0.2)" />
          <circle
            cx={cx}
            cy={cy}
            r={5}
            fill="#121215"
            stroke="#FFFFFF"
            strokeWidth={2}
          />
        </g>
      );
    },
    []
  );

  const handleSelectOption = (next: ReportRangeKey) => {
    setRangeOpen(false);
    if (next === "custom") {
      setCalendarOpen(true);
      return;
    }
    onRangeChange(next);
  };

  const applyCustomRange = () => {
    if (draftRange?.from && draftRange?.to) {
      setCalendarOpen(false);
      onRangeChange("custom", draftRange);
    }
  };

  const showInitialSkeleton = isLoading && data.length === 0;

  return (
    <motion.div
      variants={REPORTS_CONTAINER_VARIANTS}
      initial={reducedMotion ? false : "hidden"}
      animate="visible"
      className="h-full min-w-0"
    >
      <Card className="flex h-full min-w-0 flex-col rounded-xl border-2 border-border/70 bg-card/75 shadow-xs">
        <CardHeader className="flex flex-col gap-3 border-b-2 border-border/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <BarChart3
                aria-hidden="true"
                className="size-4 shrink-0 text-[#665AEF]"
              />
              <CardTitle className="font-heading text-sm font-semibold tracking-tight text-foreground sm:text-base">
                Reports Overview
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-muted-foreground">
              {description}
            </CardDescription>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <DropdownMenu open={rangeOpen} onOpenChange={setRangeOpen}>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Select chart date range"
                    className="h-9 min-w-[156px] justify-between rounded-lg border-2 border-border/80 bg-secondary/40 px-3 text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-secondary/70 cursor-pointer"
                  />
                }
              >
                <span className="truncate">{selectedLabel}</span>
                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                    rangeOpen && "rotate-180"
                  )}
                />
              </DropdownMenuTrigger>
              <AnimatePresence>
                {rangeOpen && (
                  <DropdownMenuContent
                    align="end"
                    sideOffset={8}
                    className="w-48 overflow-hidden rounded-xl border-2 border-border bg-card/95 p-1 shadow-xl backdrop-blur-xl"
                  >
                    <DropdownMenuGroup
                      className="space-y-0.5"
                      onPointerLeave={() => setHoveredOption(null)}
                    >
                      {RANGE_OPTIONS.map((opt) => {
                        const isSelected = range === opt.value;
                        return (
                          <DropdownMenuItem
                            key={opt.value}
                            onPointerEnter={() => setHoveredOption(opt.value)}
                            onClick={() => handleSelectOption(opt.value)}
                            className="relative z-0 group flex cursor-pointer items-center justify-between gap-2 rounded-md bg-transparent! px-2.5 py-1.5 text-xs font-medium transition-colors hover:text-accent-foreground focus:text-accent-foreground"
                          >
                            {hoveredOption === opt.value && (
                              <motion.div
                                layoutId="reports-range-dropdown-hover"
                                className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                                transition={{
                                  type: "spring",
                                  bounce: 0.3,
                                  duration: 0.4,
                                }}
                              />
                            )}
                            <span
                              className={cn(
                                isSelected && "font-semibold text-[#a594fd]"
                              )}
                            >
                              {opt.label}
                            </span>
                            {isSelected && (
                              <Check className="size-3.5 shrink-0 text-[#665AEF]" />
                            )}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                )}
              </AnimatePresence>
            </DropdownMenu>

            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Pick custom date range"
                    className="size-9 rounded-lg border-2 border-border/80 bg-secondary/40 text-muted-foreground transition-colors hover:border-border hover:bg-secondary/70 hover:text-foreground cursor-pointer"
                  />
                }
              >
                <CalendarIcon className="size-3.5" />
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-auto rounded-xl border-2 border-border bg-card/95 p-3 text-foreground shadow-xl backdrop-blur-xl"
              >
                <div className="flex flex-col gap-3">
                  <Calendar
                    mode="range"
                    selected={draftRange}
                    onSelect={setDraftRange}
                    numberOfMonths={1}
                    disabled={{ after: new Date() }}
                  />
                  <div className="flex items-center justify-end gap-2 border-t-2 border-border/50 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCalendarOpen(false)}
                      className="rounded-lg border-2 border-border/80 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!draftRange?.from || !draftRange?.to}
                      onClick={applyCustomRange}
                      className="rounded-lg border-2 border-[#665AEF] bg-[#665AEF] text-xs text-white hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
                    >
                      Apply Range
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-5 px-3 pt-5 pb-5 sm:px-6">
          {showInitialSkeleton ? (
            <Skeleton className="h-[244px] w-full rounded-lg" />
          ) : (
            <div
              ref={chartRootRef}
              className={cn(
                "relative h-[244px] w-full min-w-0 transition-opacity duration-200",
                isLoading && "opacity-65"
              )}
              role="img"
              aria-label={`Reports overview chart showing generated reports, exported reports, and unique users across ${data.length} periods.`}
            >
              <ChartContainer
                config={chartConfig}
                className="aspect-auto h-full w-full"
                initialDimension={{ width: 640, height: 244 }}
              >
                <ComposedChart
                  data={data}
                  margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                  barGap={4}
                  onMouseMove={(state) => {
                    const idx =
                      typeof state?.activeTooltipIndex === "number"
                        ? state.activeTooltipIndex
                        : -1;
                    const pt = idx >= 0 ? data[idx] : undefined;
                    setHoveredKey(pt?.key ?? null);
                  }}
                  onMouseLeave={() => setHoveredKey(null)}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="#27272A"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={{ stroke: "#27272A" }}
                    tickMargin={10}
                    minTickGap={16}
                    tick={{ fill: "#71717A", fontSize: 12 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={10}
                    domain={[0, yDomainMax]}
                    ticks={yTicks}
                    tick={{ fill: "#71717A", fontSize: 12 }}
                  />
                  <ChartTooltip
                    cursor={{
                      stroke: "rgba(161, 161, 170, 0.25)",
                      strokeWidth: 1,
                      strokeDasharray: "3 3",
                      fill: "rgba(161, 161, 170, 0.05)",
                    }}
                    wrapperStyle={{ outline: "none", zIndex: 30 }}
                    content={<OverviewChartTooltip />}
                  />
                  <Bar
                    dataKey="generated"
                    name="Reports Generated"
                    fill="#665AEF"
                    maxBarSize={18}
                    shape={generatedBarShape}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="exported"
                    name="Reports Exported"
                    fill="#3B82F6"
                    maxBarSize={18}
                    shape={exportedBarShape}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotoneX"
                    dataKey="uniqueUsers"
                    name="Unique Users"
                    stroke="#E4E4E7"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity={
                      activeSeries && activeSeries !== "uniqueUsers" ? 0.3 : 1
                    }
                    dot={renderLineDot}
                    activeDot={renderActiveDot}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ChartContainer>
              {!hasActivity && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6">
                  <span className="rounded-lg border-2 border-border/80 bg-background/90 px-3 py-1.5 text-xs text-muted-foreground shadow-xs">
                    No report activity recorded for this period
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Interactive Legend with Framer Motion stagger & safe bottom padding */}
          <div
            aria-label="Chart legend"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1 text-xs"
          >
            {SERIES_META.map((series, idx) => {
              const isDimmed = activeSeries && activeSeries !== series.key;
              return (
                <motion.button
                  key={series.key}
                  type="button"
                  custom={idx}
                  variants={REPORTS_LEGEND_ITEM_VARIANTS}
                  initial={reducedMotion ? false : "hidden"}
                  animate="visible"
                  onMouseEnter={() => setActiveSeries(series.key)}
                  onMouseLeave={() => setActiveSeries(null)}
                  onFocus={() => setActiveSeries(series.key)}
                  onBlur={() => setActiveSeries(null)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-md px-1.5 py-0.5 text-xs transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#665AEF]/40 cursor-pointer",
                    isDimmed
                      ? "text-muted-foreground/50 opacity-60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {series.kind === "bar" ? (
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: series.color }}
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="inline-flex items-center" aria-hidden="true">
                      <span className="h-[2px] w-2 bg-[#E4E4E7]" />
                      <span className="size-2 rounded-full border-2 border-[#E4E4E7] bg-card" />
                      <span className="h-[2px] w-2 bg-[#E4E4E7]" />
                    </span>
                  )}
                  <span>{series.label}</span>
                </motion.button>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
