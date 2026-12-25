"use client";

import { motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { useInView } from "react-intersection-observer";
import {
  FileText,
  Clock3,
  Download,
  Users,
  ArrowUp,
  ArrowDown,
  Minus,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReportStatMetric, ReportsDashboardStats } from "../metadata";

function RollingMetricValue({ value }: { value: number }) {
  const { ref, inView } = useInView({ triggerOnce: true, threshold: 0.1 });

  return (
    <span ref={ref} className="inline-block">
      <NumberFlow
        value={inView ? value : 0}
        trend={1}
        className="font-heading text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl"
      />
    </span>
  );
}

interface ReportStatCardProps {
  title: string;
  metric: ReportStatMetric;
  icon: LucideIcon;
  iconColorClass: string;
  index: number;
}

export function ReportStatCard({
  title,
  metric,
  icon: Icon,
  iconColorClass,
  index,
}: ReportStatCardProps) {
  const isUp = metric.trend === "up";
  const isDown = metric.trend === "down";

  const trendText =
    metric.deltaPercent === null
      ? metric.value > 0
        ? "New"
        : "0%"
      : `${metric.deltaPercent > 0 ? "+" : ""}${metric.deltaPercent}%`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.35,
        delay: index * 0.04,
        ease: [0.16, 1, 0.3, 1],
      }}
      className="h-full"
    >
      <Card className="flex h-full flex-col justify-between gap-3 rounded-xl border-2 border-border/70 bg-card/75 p-4 shadow-xs transition-all duration-200 hover:border-border/90 hover:bg-card/90 sm:p-5">
        {/* Header: Label + pure inline icon (matches Dashboard & Cases cards, zero icon boxes) */}
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-medium text-muted-foreground sm:text-sm">
            {title}
          </span>
          <Icon
            aria-hidden="true"
            className={cn("size-4 shrink-0 sm:size-5", iconColorClass)}
          />
        </div>

        {/* Hero metric rolling number & comparison delta */}
        <div className="flex flex-col gap-1.5">
          <div className="text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl">
            <RollingMetricValue value={metric.value} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium tabular-nums",
                isUp && "text-emerald-400",
                isDown && "text-rose-400",
                !isUp && !isDown && "text-muted-foreground"
              )}
            >
              {isUp ? (
                <ArrowUp aria-hidden="true" className="size-3 shrink-0" />
              ) : isDown ? (
                <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
              ) : (
                <Minus aria-hidden="true" className="size-3 shrink-0" />
              )}
              <span>{trendText}</span>
            </span>
            <span className="truncate text-[11px] text-muted-foreground sm:text-xs">
              {metric.comparisonLabel}
            </span>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}

interface ReportStatsGridProps {
  stats: Pick<
    ReportsDashboardStats,
    "totalReports" | "reportsGenerated" | "reportsExported" | "activeUsers"
  >;
}

export function ReportStatsGrid({ stats }: ReportStatsGridProps) {
  const cards = [
    {
      title: "Total Reports",
      metric: stats.totalReports,
      icon: FileText,
      iconColorClass: "text-[#665AEF]",
    },
    {
      title: "Reports Generated",
      metric: stats.reportsGenerated,
      icon: Clock3,
      iconColorClass: "text-blue-400",
    },
    {
      title: "Reports Exported",
      metric: stats.reportsExported,
      icon: Download,
      iconColorClass: "text-[#a594fd]",
    },
    {
      title: "Active Users",
      metric: stats.activeUsers,
      icon: Users,
      iconColorClass: "text-emerald-400",
    },
  ];

  return (
    <section
      aria-label="Report statistics"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4"
    >
      {cards.map((card, index) => (
        <ReportStatCard
          key={card.title}
          title={card.title}
          metric={card.metric}
          icon={card.icon}
          iconColorClass={card.iconColorClass}
          index={index}
        />
      ))}
    </section>
  );
}
