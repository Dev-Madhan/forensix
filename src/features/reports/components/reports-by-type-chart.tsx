"use client";

import * as React from "react";
import gsap from "gsap";
import { motion, useReducedMotion } from "motion/react";
import { PieChart, Pie, Label } from "recharts";
import { PieChart as PieChartIcon } from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ReportTypeSlice } from "../metadata";
import {
  REPORTS_CONTAINER_VARIANTS,
  REPORTS_LEGEND_ITEM_VARIANTS,
  REPORTS_MOTION_DURATION,
  REPORTS_MOTION_EASE,
  buildDonutSectorPath,
  prefersReducedMotion,
} from "../motion";

interface DonutTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: ReportTypeSlice;
  }>;
}

function DonutChartTooltip({ active, payload }: DonutTooltipProps) {
  const reduced = useReducedMotion();
  const slice = payload?.[0]?.payload;
  if (!active || !slice || slice.count <= 0) return null;

  return (
    <motion.div
      key="donut-tooltip"
      initial={reduced ? false : { opacity: 0, scale: 0.98, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{
        duration: REPORTS_MOTION_DURATION.tooltip,
        ease: REPORTS_MOTION_EASE.framer,
      }}
      className="min-w-[190px] rounded-[10px] border border-zinc-700/80 bg-[#141418]/98 px-3.5 py-3 text-xs text-zinc-100 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
    >
      <div className="mb-2.5 flex items-center gap-2 font-semibold text-zinc-100">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: slice.color }}
        />
        <span>{slice.label}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-6 leading-none">
          <span className="text-zinc-400">Total Reports</span>
          <span className="font-medium text-zinc-100 tabular-nums">
            {slice.count.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6 leading-none">
          <span className="text-zinc-400">Percentage</span>
          <span className="font-medium text-zinc-100 tabular-nums">
            {slice.percentage}%
          </span>
        </div>
      </div>
    </motion.div>
  );
}

interface SectorAngle {
  start: number;
  end: number;
}

const INNER_R = 50;
const BASE_OUTER_R = 73;
const ACTIVE_OUTER_R = 78;

interface ReportsByTypeChartProps {
  data: ReportTypeSlice[];
  isLoading?: boolean;
}

export function ReportsByTypeChart({
  data,
  isLoading = false,
}: ReportsByTypeChartProps) {
  const reducedMotion = useReducedMotion();
  const [activeType, setActiveType] = React.useState<string | null>(null);

  const svgHostRef = React.useRef<HTMLDivElement | null>(null);
  const centerCountRef = React.useRef<SVGTSpanElement | null>(null);
  const hasSweptRef = React.useRef(false);
  const prevTotalRef = React.useRef(0);
  const prevAnglesRef = React.useRef<Map<string, SectorAngle>>(new Map());
  const sweepTimelineRef = React.useRef<gsap.core.Tween | null>(null);
  const hoverTweensRef = React.useRef<Map<string, gsap.core.Tween>>(new Map());
  const outerRadiiRef = React.useRef<Map<string, number>>(new Map());

  const total = React.useMemo(
    () => data.reduce((sum, item) => sum + item.count, 0),
    [data]
  );

  const nonZeroData = React.useMemo(
    () => data.filter((item) => item.count > 0),
    [data]
  );

  const chartConfig = React.useMemo(() => {
    const cfg: ChartConfig = {};
    for (const item of data) {
      cfg[item.type] = { label: item.label, color: item.color };
    }
    return cfg;
  }, [data]);

  const activeSlice = React.useMemo(
    () => (activeType ? nonZeroData.find((s) => s.type === activeType) ?? null : null),
    [activeType, nonZeroData]
  );

  const targetAngles = React.useMemo(() => {
    const map = new Map<string, SectorAngle>();
    if (total <= 0 || nonZeroData.length === 0) return map;
    if (nonZeroData.length === 1) {
      map.set(nonZeroData[0].type, { start: 90, end: -270 });
      return map;
    }
    const gap = 2; // subtle clean separation when multiple categories exist
    const usable = 360 - gap * nonZeroData.length;
    let cursor = 90;
    for (const s of nonZeroData) {
      const span = (s.count / total) * usable;
      map.set(s.type, { start: cursor, end: cursor - span });
      cursor -= span + gap;
    }
    return map;
  }, [nonZeroData, total]);

  const renderData =
    nonZeroData.length > 0
      ? nonZeroData
      : [
          {
            type: "EMPTY" as const,
            label: "No reports",
            count: 1,
            percentage: 0,
            color: "#27272A",
          },
        ];

  const dataSig = React.useMemo(
    () => `${total}|${nonZeroData.map((s) => `${s.type}:${s.count}`).join(",")}`,
    [nonZeroData, total]
  );

  // Clockwise 12 o'clock radial reveal (initial) & angle morphing (updates) via GSAP
  React.useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;

    sweepTimelineRef.current?.kill();

    const applyArcs = (
      progress: number,
      mode: "sweep" | "morph" | "snap"
    ) => {
      const paths = Array.from(
        host.querySelectorAll<SVGPathElement>("path[data-donut-slice]")
      );
      for (const path of paths) {
        const type = path.dataset.donutSlice || "";
        const cx = Number(path.dataset.cx || "84");
        const cy = Number(path.dataset.cy || "84");
        const target = targetAngles.get(type);
        if (!target) continue;

        const r = outerRadiiRef.current.get(type) ?? BASE_OUTER_R;
        if (mode === "snap") {
          path.setAttribute(
            "d",
            buildDonutSectorPath(cx, cy, INNER_R, r, target.start, target.end)
          );
        } else if (mode === "sweep") {
          // Reveal clockwise from 12 o'clock (90°) up to current frontier angle
          const frontier = 90 - 360 * progress;
          if (frontier >= target.start) {
            path.setAttribute("d", "");
          } else {
            const clampedEnd = Math.max(target.end, frontier);
            path.setAttribute(
              "d",
              buildDonutSectorPath(cx, cy, INNER_R, r, target.start, clampedEnd)
            );
          }
        } else {
          const prev = prevAnglesRef.current.get(type) ?? {
            start: target.start,
            end: target.start,
          };
          const start = prev.start + (target.start - prev.start) * progress;
          const end = prev.end + (target.end - prev.end) * progress;
          path.setAttribute(
            "d",
            buildDonutSectorPath(cx, cy, INNER_R, r, start, end)
          );
        }
      }
    };

    const raf = requestAnimationFrame(() => {
      const skip = reducedMotion || prefersReducedMotion();

      if (total <= 0) {
        if (centerCountRef.current) centerCountRef.current.textContent = "0";
        prevTotalRef.current = 0;
        prevAnglesRef.current = new Map();
        hasSweptRef.current = true;
        return;
      }

      if (skip) {
        applyArcs(1, "snap");
        if (centerCountRef.current) {
          centerCountRef.current.textContent = total.toLocaleString();
        }
        prevTotalRef.current = total;
        prevAnglesRef.current = new Map(targetAngles);
        hasSweptRef.current = true;
        return;
      }

      const isInitial = !hasSweptRef.current;
      const startTotal = isInitial ? 0 : prevTotalRef.current;
      const duration = isInitial
        ? REPORTS_MOTION_DURATION.donutReveal
        : REPORTS_MOTION_DURATION.dataTransition;
      const mode: "sweep" | "morph" = isInitial ? "sweep" : "morph";
      const proxy = { t: 0, count: startTotal };

      sweepTimelineRef.current = gsap.to(proxy, {
        t: 1,
        count: total,
        duration,
        ease: REPORTS_MOTION_EASE.gsapStrongOut,
        onUpdate: () => {
          applyArcs(proxy.t, mode);
          if (!activeType && centerCountRef.current) {
            centerCountRef.current.textContent = Math.round(
              proxy.count
            ).toLocaleString();
          }
        },
        onComplete: () => {
          applyArcs(1, "snap");
          if (!activeType && centerCountRef.current) {
            centerCountRef.current.textContent = total.toLocaleString();
          }
          prevTotalRef.current = total;
          prevAnglesRef.current = new Map(targetAngles);
          hasSweptRef.current = true;
        },
      });
    });

    return () => {
      cancelAnimationFrame(raf);
      sweepTimelineRef.current?.kill();
    };
  }, [dataSig, targetAngles, total, reducedMotion, activeType]);

  // Smooth outer radius expansion (+5px) on hover or keyboard focus
  React.useEffect(() => {
    const host = svgHostRef.current;
    if (!host || total <= 0) return;
    const skip = reducedMotion || prefersReducedMotion();
    const paths = Array.from(
      host.querySelectorAll<SVGPathElement>("path[data-donut-slice]")
    );

    for (const path of paths) {
      const type = path.dataset.donutSlice || "";
      const cx = Number(path.dataset.cx || "84");
      const cy = Number(path.dataset.cy || "84");
      const angle = targetAngles.get(type);
      if (!angle) continue;

      const targetR = activeType === type ? ACTIVE_OUTER_R : BASE_OUTER_R;
      const startR = outerRadiiRef.current.get(type) ?? BASE_OUTER_R;

      hoverTweensRef.current.get(type)?.kill();

      if (skip) {
        outerRadiiRef.current.set(type, targetR);
        path.setAttribute(
          "d",
          buildDonutSectorPath(cx, cy, INNER_R, targetR, angle.start, angle.end)
        );
        continue;
      }

      const proxy = { r: startR };
      const tween = gsap.to(proxy, {
        r: targetR,
        duration: 0.2,
        ease: REPORTS_MOTION_EASE.gsapOut,
        onUpdate: () => {
          outerRadiiRef.current.set(type, proxy.r);
          path.setAttribute(
            "d",
            buildDonutSectorPath(cx, cy, INNER_R, proxy.r, angle.start, angle.end)
          );
        },
      });
      hoverTweensRef.current.set(type, tween);
    }
  }, [activeType, targetAngles, total, reducedMotion]);

  // Keep center count accurate when leaving hover state
  React.useEffect(() => {
    if (!centerCountRef.current) return;
    centerCountRef.current.textContent = (
      activeSlice ? activeSlice.count : total
    ).toLocaleString();
  }, [activeSlice, total]);

  const renderSector = React.useCallback(
    (props: {
      cx?: number;
      cy?: number;
      fill?: string;
      payload?: { type: string };
    }) => {
      const cx = props.cx ?? 84;
      const cy = props.cy ?? 84;
      const type = props.payload?.type || "EMPTY";

      if (type === "EMPTY" || total <= 0) {
        return (
          <path
            d={buildDonutSectorPath(cx, cy, INNER_R, BASE_OUTER_R, 90, -270)}
            fill="#27272A"
            fillRule="evenodd"
          />
        );
      }

      const angle = targetAngles.get(type);
      const r = outerRadiiRef.current.get(type) ?? BASE_OUTER_R;
      const d = angle
        ? buildDonutSectorPath(cx, cy, INNER_R, r, angle.start, angle.end)
        : "";
      const isDimmed = activeType !== null && activeType !== type;
      const isActive = activeType === type;

      return (
        <path
          data-donut-slice={type}
          data-cx={cx}
          data-cy={cy}
          d={d}
          fill={props.fill}
          fillRule="evenodd"
          onMouseEnter={() => setActiveType(type)}
          onMouseLeave={() => setActiveType(null)}
          style={{
            opacity: isDimmed ? 0.65 : 1,
            filter: isActive ? "brightness(1.1)" : undefined,
            transition: "opacity 200ms ease, filter 200ms ease",
            cursor: "pointer",
          }}
        />
      );
    },
    [activeType, targetAngles, total]
  );

  const showInitialSkeleton = isLoading && data.length === 0;

  return (
    <motion.div
      variants={REPORTS_CONTAINER_VARIANTS}
      initial={reducedMotion ? false : "hidden"}
      animate="visible"
      className="h-full min-w-0"
    >
      <Card className="flex h-full min-w-0 flex-col rounded-xl border-2 border-border/70 bg-card/75 shadow-xs">
        <CardHeader className="flex flex-col gap-1 border-b-2 border-border/40 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2">
            <PieChartIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-[#a594fd]"
            />
            <CardTitle className="font-heading text-sm font-semibold tracking-tight text-foreground sm:text-base">
              Reports by Type
            </CardTitle>
          </div>
          <CardDescription className="text-xs text-muted-foreground">
            Distribution of generated reports.
          </CardDescription>
        </CardHeader>

        {/* Stacked vertical alignment: donut centered on top, column-aligned legend below */}
        <CardContent className="flex flex-1 flex-col items-center justify-center gap-4 px-5 py-4 sm:px-6">
          {showInitialSkeleton ? (
            <Skeleton className="h-[280px] w-full rounded-lg" />
          ) : (
            <>
              <div
                ref={svgHostRef}
                className={cn(
                  "size-[168px] shrink-0 transition-opacity duration-200",
                  isLoading && "opacity-65"
                )}
                role="img"
                aria-label={`Reports by type donut chart. Total reports: ${total}.`}
              >
                <ChartContainer
                  config={chartConfig}
                  className="aspect-square h-full w-full"
                  initialDimension={{ width: 168, height: 168 }}
                >
                  <PieChart>
                    {total > 0 && (
                      <ChartTooltip
                        wrapperStyle={{ outline: "none", zIndex: 30 }}
                        content={<DonutChartTooltip />}
                      />
                    )}
                    <Pie
                      data={renderData}
                      dataKey="count"
                      nameKey="label"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius={INNER_R}
                      outerRadius={BASE_OUTER_R}
                      paddingAngle={0}
                      stroke="none"
                      strokeWidth={0}
                      shape={renderSector}
                      isAnimationActive={false}
                      onMouseLeave={() => setActiveType(null)}
                    >
                      <Label
                        content={({ viewBox }) => {
                          if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                            const cx = viewBox.cx || 84;
                            const cy = viewBox.cy || 84;
                            const shortLabel = activeSlice
                              ? activeSlice.label.length > 15
                                ? `${activeSlice.label.slice(0, 14)}…`
                                : activeSlice.label
                              : "Total Reports";

                            return (
                              <text
                                x={cx}
                                y={cy}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                className="pointer-events-none select-none"
                              >
                                <tspan
                                  ref={centerCountRef}
                                  x={cx}
                                  y={activeSlice ? cy - 12 : cy - 7}
                                  className="fill-foreground font-heading text-2xl font-bold tabular-nums"
                                >
                                  {(activeSlice ? activeSlice.count : total).toLocaleString()}
                                </tspan>
                                <tspan
                                  x={cx}
                                  y={activeSlice ? cy + 8 : cy + 13}
                                  className="fill-muted-foreground text-[10.5px]"
                                >
                                  {shortLabel}
                                </tspan>
                                {activeSlice && (
                                  <tspan
                                    x={cx}
                                    y={cy + 22}
                                    className="fill-foreground/90 text-[10px] font-medium tabular-nums"
                                  >
                                    {activeSlice.percentage}%
                                  </tspan>
                                )}
                              </text>
                            );
                          }
                          return null;
                        }}
                      />
                    </Pie>
                  </PieChart>
                </ChartContainer>
              </div>

              {/* Interactive vertically stacked legend aligned cleanly below the donut */}
              <div className="flex w-full min-w-0 flex-col gap-1">
                {data.map((slice, idx) => {
                  const isInteractive = slice.count > 0;
                  const isHighlighted = activeType === slice.type;
                  const isDimmed = activeType !== null && !isHighlighted;

                  return (
                    <motion.button
                      key={slice.type}
                      type="button"
                      custom={idx}
                      variants={REPORTS_LEGEND_ITEM_VARIANTS}
                      initial={reducedMotion ? false : "hidden"}
                      animate="visible"
                      tabIndex={isInteractive ? 0 : -1}
                      onMouseEnter={() => isInteractive && setActiveType(slice.type)}
                      onMouseLeave={() => isInteractive && setActiveType(null)}
                      onFocus={() => isInteractive && setActiveType(slice.type)}
                      onBlur={() => isInteractive && setActiveType(null)}
                      className={cn(
                        "flex w-full min-w-0 items-center justify-between gap-3 rounded-md px-2 py-1 text-left text-xs leading-5 transition-[background-color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#665AEF]/40",
                        isInteractive
                          ? "cursor-pointer hover:bg-muted/45"
                          : "cursor-default",
                        isHighlighted && "bg-muted/55",
                        isDimmed && "opacity-55"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span
                          className={cn(
                            "truncate transition-colors duration-150",
                            isHighlighted
                              ? "font-medium text-foreground"
                              : "text-secondary-foreground"
                          )}
                        >
                          {slice.label}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="min-w-[2ch] text-right font-medium text-foreground">
                          {slice.count}
                        </span>
                        <span className="w-8 text-right text-muted-foreground">
                          {slice.percentage}%
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
