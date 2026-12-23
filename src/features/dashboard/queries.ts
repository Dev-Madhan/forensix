import { unstable_cache } from "next/cache";
import { prisma, withDbRetry } from "@/lib/prisma";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { CACHE_TAGS } from "@/lib/cache-tags";

export interface DashboardMetrics {
  totalCases: number;
  totalCasesDelta: string;
  totalSuspects: number;
  totalSuspectsDelta: string;
  sketchesGenerated: number;
  sketchesGeneratedDelta: string;
  casesResolved: number;
  casesResolvedDelta: string;
  activeSightings: number;
}

export interface ActivityChartPoint {
  date: string;
  cases: number;
  sketches: number;
  searches: number;
}

export interface RecentCaseItem {
  id: string;
  caseId: string;
  title: string;
  date: string;
  status: "Under Investigation" | "Open" | "Solved" | "Closed" | "Cold" | "Archived";
}

export interface RecentSketchItem {
  id: string;
  title: string;
  prompt?: string;
  date: string;
  imageUrl: string;
  caseNumber?: string;
  caseTitle?: string;
}

function calculateDelta(current: number, prior: number): string {
  if (prior === 0) {
    return current > 0 ? "+100%" : "0%";
  }
  const pct = Math.round(((current - prior) / prior) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

interface RawDashboardMetricsRow {
  total_cases: number;
  cases_last_30: number;
  cases_prior_30: number;
  cases_resolved: number;
  resolved_last_30: number;
  resolved_prior_30: number;
  total_suspects: number;
  suspects_last_30: number;
  suspects_prior_30: number;
  sketches_count: number;
  sketches_last_30: number;
  sketches_prior_30: number;
  jobs_count: number;
  active_sightings: number;
}

/**
 * Collapses 14 separate COUNT(*) round-trips into a single conditional SQL aggregate query.
 * Cached for 30s and invalidated immediately on case/criminal/sketch mutations.
 */
const fetchDashboardMetricsCached = unstable_cache(
  async (): Promise<DashboardMetrics> => {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    try {
      const rows = await withDbRetry(() =>
        prisma.$queryRaw<RawDashboardMetricsRow[]>`
          SELECT
            (SELECT COUNT(*)::int FROM "Case") AS total_cases,
            (SELECT COUNT(*)::int FROM "Case" WHERE "createdAt" >= ${thirtyDaysAgo}) AS cases_last_30,
            (SELECT COUNT(*)::int FROM "Case" WHERE "createdAt" >= ${sixtyDaysAgo} AND "createdAt" < ${thirtyDaysAgo}) AS cases_prior_30,
            (SELECT COUNT(*)::int FROM "Case" WHERE "status" IN ('CLOSED', 'ARCHIVED')) AS cases_resolved,
            (SELECT COUNT(*)::int FROM "Case" WHERE "status" IN ('CLOSED', 'ARCHIVED') AND "updatedAt" >= ${thirtyDaysAgo}) AS resolved_last_30,
            (SELECT COUNT(*)::int FROM "Case" WHERE "status" IN ('CLOSED', 'ARCHIVED') AND "updatedAt" >= ${sixtyDaysAgo} AND "updatedAt" < ${thirtyDaysAgo}) AS resolved_prior_30,
            (SELECT COUNT(*)::int FROM "Criminal") AS total_suspects,
            (SELECT COUNT(*)::int FROM "Criminal" WHERE "createdAt" >= ${thirtyDaysAgo}) AS suspects_last_30,
            (SELECT COUNT(*)::int FROM "Criminal" WHERE "createdAt" >= ${sixtyDaysAgo} AND "createdAt" < ${thirtyDaysAgo}) AS suspects_prior_30,
            (SELECT COUNT(*)::int FROM "Sketch") AS sketches_count,
            (SELECT COUNT(*)::int FROM "Sketch" WHERE "createdAt" >= ${thirtyDaysAgo}) AS sketches_last_30,
            (SELECT COUNT(*)::int FROM "Sketch" WHERE "createdAt" >= ${sixtyDaysAgo} AND "createdAt" < ${thirtyDaysAgo}) AS sketches_prior_30,
            (SELECT COUNT(*)::int FROM "GenerationJob" WHERE "status" = 'COMPLETED') AS jobs_count,
            (SELECT COUNT(*)::int FROM "SurveillanceHit") AS active_sightings
        `
      );

      const r = rows[0];
      if (!r) {
        throw new Error("Empty dashboard metrics row");
      }

      const effectiveSketches = r.sketches_count > 0 ? r.sketches_count : r.jobs_count;

      return {
        totalCases: r.total_cases,
        totalCasesDelta: calculateDelta(r.cases_last_30, r.cases_prior_30),
        totalSuspects: r.total_suspects,
        totalSuspectsDelta: calculateDelta(r.suspects_last_30, r.suspects_prior_30),
        sketchesGenerated: effectiveSketches,
        sketchesGeneratedDelta: calculateDelta(r.sketches_last_30, r.sketches_prior_30),
        casesResolved: r.cases_resolved,
        casesResolvedDelta: calculateDelta(r.resolved_last_30, r.resolved_prior_30),
        activeSightings: r.active_sightings,
      };
    } catch (error) {
      console.error("Error fetching dashboard metrics:", error);
      return {
        totalCases: 0,
        totalCasesDelta: "0%",
        totalSuspects: 0,
        totalSuspectsDelta: "0%",
        sketchesGenerated: 0,
        sketchesGeneratedDelta: "0%",
        casesResolved: 0,
        casesResolvedDelta: "0%",
        activeSightings: 0,
      };
    }
  },
  ["dashboard-metrics-v1"],
  {
    revalidate: 30,
    tags: [CACHE_TAGS.DASHBOARD, CACHE_TAGS.CASES, CACHE_TAGS.CRIMINALS, CACHE_TAGS.SKETCHES],
  }
);

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  return fetchDashboardMetricsCached();
}

interface RawChartSeriesRow {
  series: string;
  bucket: string;
  cnt: number;
}

/**
 * Collapses 5 raw-row findMany queries into a single SQL GROUP BY aggregation.
 * Transfers only per-day integer counts instead of thousands of timestamp rows.
 */
const fetchDashboardChartDataCached = unstable_cache(
  async (timeframe: "7d" | "30d" | "90d"): Promise<ActivityChartPoint[]> => {
    const days = timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30;
    const now = new Date();
    const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const buckets: Record<string, { cases: number; sketches: number; searches: number }> = {};
    for (let i = days; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dateStr = d.toISOString().slice(0, 10);
      buckets[dateStr] = { cases: 0, sketches: 0, searches: 0 };
    }

    try {
      const rows = await withDbRetry(() =>
        prisma.$queryRaw<RawChartSeriesRow[]>`
          SELECT 'cases' AS series, TO_CHAR(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS bucket, COUNT(*)::int AS cnt
          FROM "Case" WHERE "createdAt" >= ${startDate} GROUP BY bucket
          UNION ALL
          SELECT 'sketches' AS series, TO_CHAR(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS bucket, COUNT(*)::int AS cnt
          FROM "Sketch" WHERE "createdAt" >= ${startDate} GROUP BY bucket
          UNION ALL
          SELECT 'jobs' AS series, TO_CHAR(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS bucket, COUNT(*)::int AS cnt
          FROM "GenerationJob" WHERE "createdAt" >= ${startDate} AND "status" = 'COMPLETED' GROUP BY bucket
          UNION ALL
          SELECT 'hits' AS series, TO_CHAR(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS bucket, COUNT(*)::int AS cnt
          FROM "SurveillanceHit" WHERE "createdAt" >= ${startDate} GROUP BY bucket
          UNION ALL
          SELECT 'audits' AS series, TO_CHAR(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS bucket, COUNT(*)::int AS cnt
          FROM "AuditLog" WHERE "createdAt" >= ${startDate} GROUP BY bucket
        `
      );

      let hasSketches = false;
      for (const row of rows) {
        if (row.series === "sketches" && row.cnt > 0) {
          hasSketches = true;
          break;
        }
      }

      for (const row of rows) {
        const target = buckets[row.bucket];
        if (!target) continue;
        if (row.series === "cases") {
          target.cases += row.cnt;
        } else if (row.series === "sketches") {
          target.sketches += row.cnt;
        } else if (row.series === "jobs" && !hasSketches) {
          target.sketches += row.cnt;
        } else if (row.series === "hits" || row.series === "audits") {
          target.searches += row.cnt;
        }
      }

      return Object.entries(buckets)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, data]) => ({
          date,
          cases: data.cases,
          sketches: data.sketches,
          searches: data.searches,
        }));
    } catch (error) {
      console.error("Error fetching dashboard chart data:", error);
      return Object.entries(buckets).map(([date, data]) => ({
        date,
        cases: data.cases,
        sketches: data.sketches,
        searches: data.searches,
      }));
    }
  },
  ["dashboard-chart-v1"],
  {
    revalidate: 60,
    tags: [CACHE_TAGS.DASHBOARD, CACHE_TAGS.CASES, CACHE_TAGS.SKETCHES],
  }
);

export async function getDashboardChartData(
  timeframe: "7d" | "30d" | "90d" = "30d"
): Promise<ActivityChartPoint[]> {
  return fetchDashboardChartDataCached(timeframe);
}

const fetchRecentCasesCached = unstable_cache(
  async (limit: number): Promise<RecentCaseItem[]> => {
    try {
      const cases = await withDbRetry(() =>
        prisma.case.findMany({
          take: limit,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            caseNumber: true,
            title: true,
            status: true,
            createdAt: true,
          },
        })
      );

      return cases.map((c) => {
        let status: RecentCaseItem["status"] = "Open";
        if (c.status === "UNDER_INVESTIGATION") {
          status = "Under Investigation";
        } else if (c.status === "ARCHIVED") {
          status = "Archived";
        } else if (c.status === "CLOSED") {
          status = "Closed";
        } else if (c.status === "COLD" || c.status === "ON_HOLD") {
          status = "Cold";
        } else if (c.status === "OPEN") {
          status = "Open";
        }

        return {
          id: c.id,
          caseId: c.caseNumber,
          title: c.title,
          date: new Date(c.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          status,
        };
      });
    } catch (error) {
      console.error("Error fetching recent cases:", error);
      return [];
    }
  },
  ["dashboard-recent-cases-v1"],
  {
    revalidate: 30,
    tags: [CACHE_TAGS.DASHBOARD, CACHE_TAGS.CASES],
  }
);

export async function getRecentCases(limit = 5): Promise<RecentCaseItem[]> {
  return fetchRecentCasesCached(limit);
}

function formatPromptTitle(prompt?: string | null): string {
  if (!prompt) return "AI Composite Portrait";
  const lower = prompt.toLowerCase();
  const gender = lower.includes("female") || lower.includes("woman") ? "Female Suspect" : "Male Suspect";
  const ageMatch = prompt.match(/(\d{2})\s*(?:to\s*(\d{2}))?\s*(?:years|yr|yo|s\b)?/i);
  if (ageMatch) {
    if (ageMatch[2]) {
      return `${gender} • ~${ageMatch[1]}–${ageMatch[2]} Yrs`;
    }
    return `${gender} • ~${ageMatch[1]} Yrs`;
  }
  return `${gender} • Composite`;
}

interface RawRecentSketchRow {
  id: string;
  description: string | null;
  createdAt: Date;
  caseNumber: string | null;
  caseTitle: string | null;
  is_inline: boolean;
  external_url: string | null;
}

interface RawRecentJobRow {
  id: string;
  prompt: string | null;
  caseId: string | null;
  createdAt: Date;
  is_inline: boolean;
  external_url: string | null;
}

/**
 * Fetches recent composite sketch metadata WITHOUT transferring multi-MB base64
 * data URIs stored in legacy Sketch/GenerationJob rows (previously 17.24 MB / 26.2s).
 * Inline data URIs are routed through authenticated `/api/sketches/[id]/image?source=...&w=256`.
 */
const fetchRecentSketchesCached = unstable_cache(
  async (limit: number): Promise<RecentSketchItem[]> => {
    try {
      const fetchTake = limit * 2;
      const [dbSketches, dbJobs] = await withDbRetry(() =>
        Promise.all([
          prisma.$queryRaw<RawRecentSketchRow[]>`
            SELECT
              s.id,
              s.description,
              s."createdAt",
              c."caseNumber",
              c.title AS "caseTitle",
              (s."imageUrl" LIKE 'data:%') AS is_inline,
              CASE WHEN s."imageUrl" LIKE 'data:%' THEN NULL ELSE s."imageUrl" END AS external_url
            FROM "Sketch" s
            LEFT JOIN "Case" c ON c.id = s."caseId"
            ORDER BY s."createdAt" DESC
            LIMIT ${fetchTake}
          `,
          prisma.$queryRaw<RawRecentJobRow[]>`
            SELECT
              id,
              prompt,
              "caseId",
              "createdAt",
              ("imageUrl" LIKE 'data:%') AS is_inline,
              CASE WHEN "imageUrl" LIKE 'data:%' THEN NULL ELSE "imageUrl" END AS external_url
            FROM "GenerationJob"
            WHERE status = 'COMPLETED' AND "imageUrl" IS NOT NULL
            ORDER BY "createdAt" DESC
            LIMIT ${fetchTake}
          `,
        ])
      );

      const jobCaseIds = Array.from(
        new Set(dbJobs.map((j) => j.caseId).filter(Boolean) as string[])
      );
      const matchingCases =
        jobCaseIds.length > 0
          ? await prisma.case
              .findMany({
                where: {
                  OR: [{ id: { in: jobCaseIds } }, { caseNumber: { in: jobCaseIds } }],
                },
                select: { id: true, caseNumber: true, title: true },
              })
              .catch(() => [])
          : [];

      const caseMap = new Map<string, { caseNumber: string; title: string }>();
      for (const c of matchingCases) {
        caseMap.set(c.id, { caseNumber: c.caseNumber, title: c.title });
        caseMap.set(c.caseNumber, { caseNumber: c.caseNumber, title: c.title });
      }

      const combined: Array<{
        id: string;
        title: string;
        prompt?: string;
        date: string;
        imageUrl: string;
        caseNumber: string;
        caseTitle: string;
        createdAt: number;
      }> = [];

      for (const s of dbSketches) {
        const resolvedUrl = s.is_inline
          ? `/api/sketches/${encodeURIComponent(s.id)}/image?source=sketch&w=256`
          : getSafeStorageUrl(s.external_url, "/images/sketches/sketch-01.jpg", { width: 256 }) ||
            "/images/sketches/sketch-01.jpg";

        combined.push({
          id: s.id,
          title: formatPromptTitle(s.description),
          prompt: s.description || undefined,
          date: new Date(s.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          imageUrl: resolvedUrl,
          caseNumber: s.caseNumber || "FX-2026-185",
          caseTitle: s.caseTitle || "Operation Apex: Downtown Transit Incident",
          createdAt: new Date(s.createdAt).getTime(),
        });
      }

      for (const j of dbJobs) {
        if (combined.some((item) => item.id === j.id)) {
          continue;
        }
        const matched = j.caseId ? caseMap.get(j.caseId) : undefined;
        const resolvedUrl = j.is_inline
          ? `/api/sketches/${encodeURIComponent(j.id)}/image?source=job&w=256`
          : getSafeStorageUrl(j.external_url, "/images/sketches/sketch-01.jpg", { width: 256 }) ||
            "/images/sketches/sketch-01.jpg";

        combined.push({
          id: j.id,
          title: formatPromptTitle(j.prompt),
          prompt: j.prompt || undefined,
          date: new Date(j.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          imageUrl: resolvedUrl,
          caseNumber: matched?.caseNumber || "FX-2026-185",
          caseTitle: matched?.title || "Operation Apex: Downtown Transit Incident",
          createdAt: new Date(j.createdAt).getTime(),
        });
      }

      combined.sort((a, b) => b.createdAt - a.createdAt);

      const seenIds = new Set<string>();
      const uniqueList: RecentSketchItem[] = [];
      for (const item of combined) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          uniqueList.push({
            id: item.id,
            title: item.title,
            prompt: item.prompt,
            date: item.date,
            imageUrl: item.imageUrl,
            caseNumber: item.caseNumber,
            caseTitle: item.caseTitle,
          });
        }
        if (uniqueList.length >= limit) break;
      }

      return uniqueList;
    } catch (error) {
      console.error("Error fetching recent sketches:", error);
      return [];
    }
  },
  ["dashboard-recent-sketches-v2"],
  {
    revalidate: 30,
    tags: [CACHE_TAGS.DASHBOARD, CACHE_TAGS.SKETCHES],
  }
);

export async function getRecentSketches(limit = 4): Promise<RecentSketchItem[]> {
  return fetchRecentSketchesCached(limit);
}
