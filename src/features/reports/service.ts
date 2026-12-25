import "server-only";
import crypto from "node:crypto";
import React from "react";
import { revalidateTag } from "next/cache";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { renderToBuffer } from "@react-pdf/renderer";
import { prisma, withDbRetry } from "@/lib/prisma";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { broadcastReportEvent } from "@/lib/report-events";
import { recordAuditLogAction } from "@/features/audit/actions";
import { getCaseReportSource } from "./queries";
import { buildCaseReportData } from "./buildReportData";
import { CaseReportDocument } from "./pdf/CaseReportDocument";
import { ForensixGenericReportDocument } from "./pdf/ForensixGenericReportDocument";
import { buildReportCsvBuffer } from "./export/csv-builder";
import { buildReportDocxBuffer } from "./export/docx-builder";
import {
  CLASSIFICATION_RANK,
  REPORT_TYPES,
  REPORT_TYPE_COLORS,
  REPORT_TYPE_LABEL,
  buildSuggestedReportTitle,
  canAccessClassification,
  computeSafeTrend,
  formatReportFilename,
  getMinimumClassificationForSource,
  parseReportEnvelope,
  type ForensicReportClassification,
  type ForensicReportFormat,
  type ForensicReportType,
  type GenerateReportInput,
  type RelatedRecordSummary,
  type ReportDetailItem,
  type ReportListItem,
  type ReportRangeKey,
  type ReportSectionId,
  type ReportSectionSnapshot,
  type ReportVersionSummary,
  type ReportsDashboardStats,
  type ReportsOverviewPoint,
  type StoredReportEnvelope,
} from "./metadata";

export interface SessionActor {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface ListReportsParams {
  q?: string;
  type?: string;
  status?: string;
  classification?: string;
  caseId?: string;
  authorId?: string;
  from?: string;
  to?: string;
  sort?: "date" | "updated" | "title" | "status" | "type";
  order?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

type RawReportRow = {
  id: string;
  title: string;
  content: string;
  fileUrl: string | null;
  caseId: string;
  authorId: string;
  createdAt: Date;
  updatedAt: Date;
  case: { caseNumber: string };
  author: { name: string; email: string; role: string };
};

const REPORT_SELECT = {
  id: true,
  title: true,
  content: true,
  fileUrl: true,
  caseId: true,
  authorId: true,
  createdAt: true,
  updatedAt: true,
  case: { select: { caseNumber: true } },
  author: { select: { name: true, email: true, role: true } },
} as const;

function maxTimestamp(...dates: Array<Date | string | null | undefined>): string {
  let latest = 0;
  for (const d of dates) {
    if (!d) continue;
    const ms = typeof d === "string" ? new Date(d).getTime() : d.getTime();
    if (Number.isFinite(ms) && ms > latest) latest = ms;
  }
  return new Date(latest || Date.now()).toISOString();
}

function buildInclusiveDateRange(
  dateFrom?: string | null,
  dateTo?: string | null
): { gte?: Date; lte?: Date } | undefined {
  const filter: { gte?: Date; lte?: Date } = {};
  if (dateFrom) {
    const start = new Date(`${dateFrom.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isNaN(start.getTime())) filter.gte = start;
  }
  if (dateTo) {
    const end = new Date(`${dateTo.slice(0, 10)}T23:59:59.999Z`);
    if (!Number.isNaN(end.getTime())) filter.lte = end;
  }
  return filter.gte || filter.lte ? filter : undefined;
}

function toLineageKey(id: string, env: StoredReportEnvelope): string {
  return env.parentReportId || id;
}

function mapRowToItems(
  row: RawReportRow,
  actor: SessionActor,
  lineageMaxVersion: Map<string, number>,
  caseFreshness: Map<string, number>,
  criminalFreshness: Map<string, number>
): { list: ReportListItem; detail: ReportDetailItem; env: StoredReportEnvelope } {
  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });

  const isOwner = row.authorId === actor.id;
  const isAdmin = actor.role.toUpperCase() === "ADMIN";
  const lineageKey = toLineageKey(row.id, env);
  const maxVersion = lineageMaxVersion.get(lineageKey) ?? env.version;
  const isLatestVersion = env.version >= maxVersion;

  const snapMs = env.sourceDataTimestamp
    ? new Date(env.sourceDataTimestamp).getTime()
    : row.createdAt.getTime();
  let sourceMaxMs = 0;
  if (env.scope === "CRIMINAL" && env.relatedRecordId) {
    sourceMaxMs = criminalFreshness.get(env.relatedRecordId) ?? 0;
  } else if (env.scope === "CASE") {
    sourceMaxMs = caseFreshness.get(row.caseId) ?? 0;
  }
  const sourceUpdatedSinceGeneration =
    Number.isFinite(snapMs) && sourceMaxMs > snapMs + 1500;

  const downloadRoute = `/api/reports/${encodeURIComponent(row.id)}/download`;
  const list: ReportListItem = {
    id: row.id,
    reportNumber: env.reportNumber,
    version: env.version,
    parentReportId: env.parentReportId,
    previousVersionId: env.previousVersionId,
    sourceDataTimestamp: env.sourceDataTimestamp || row.createdAt.toISOString(),
    isLatestVersion,
    sourceUpdatedSinceGeneration,
    title: row.title,
    description: env.description,
    type: env.type,
    status: env.status,
    format: env.format,
    classification: env.classification,
    scope: env.scope,
    caseId: row.caseId,
    relatedCaseNumber: env.relatedCaseNumber || row.case.caseNumber,
    relatedRecordId: env.relatedRecordId,
    relatedRecordLabel: env.relatedRecordLabel,
    authorId: row.authorId,
    generatedByName: row.author.name,
    generatedByRole: row.author.role,
    generatedByEmail: row.author.email,
    fileUrl: env.status === "COMPLETED" || env.status === "ARCHIVED" ? downloadRoute : null,
    storageAvailable: env.status === "COMPLETED" || env.status === "ARCHIVED",
    fileSize: env.fileSize,
    sha256Hash: env.sha256Hash,
    exportCount: env.exportCount,
    exportedAt: env.exportedAt,
    completedAt: env.completedAt,
    archivedAt: env.archivedAt,
    errorMessage: env.errorMessage,
    isAiGenerated: env.isAiGenerated,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canDelete: isAdmin || isOwner,
    canArchive: isAdmin || isOwner,
    canEdit: isAdmin || isOwner,
  };

  const detail: ReportDetailItem = {
    ...list,
    notes: env.notes,
    dateRange: env.dateRange,
    includedSections: env.includedSections,
    sectionCounts: env.sectionCounts,
    sections: env.sections,
    versionHistory: [],
  };

  return { list, detail, env };
}

/**
 * Batch computes the latest source timestamp per case and per criminal (zero N+1).
 */
async function computeFreshnessMaps(
  caseIds: string[],
  criminalIds: string[]
): Promise<{
  caseFreshness: Map<string, number>;
  criminalFreshness: Map<string, number>;
}> {
  const caseFreshness = new Map<string, number>();
  const criminalFreshness = new Map<string, number>();

  const uniqueCaseIds = Array.from(new Set(caseIds.filter(Boolean)));
  const uniqueCriminalIds = Array.from(new Set(criminalIds.filter(Boolean)));

  const tasks: Promise<void>[] = [];

  if (uniqueCaseIds.length > 0) {
    tasks.push(
      (async () => {
        const [cases, evMax, witMax, skMax, susMax] = await Promise.all([
          prisma.case.findMany({
            where: { id: { in: uniqueCaseIds } },
            select: { id: true, updatedAt: true },
          }),
          prisma.evidence.groupBy({
            by: ["caseId"],
            where: { caseId: { in: uniqueCaseIds } },
            _max: { updatedAt: true },
          }),
          prisma.witness.groupBy({
            by: ["caseId"],
            where: { caseId: { in: uniqueCaseIds } },
            _max: { updatedAt: true },
          }),
          prisma.sketch.groupBy({
            by: ["caseId"],
            where: { caseId: { in: uniqueCaseIds } },
            _max: { updatedAt: true },
          }),
          prisma.caseSuspect.groupBy({
            by: ["caseId"],
            where: { caseId: { in: uniqueCaseIds } },
            _max: { updatedAt: true },
          }),
        ]);

        const bump = (id: string, dt: Date | null | undefined) => {
          if (!dt) return;
          const ms = dt.getTime();
          if (ms > (caseFreshness.get(id) ?? 0)) caseFreshness.set(id, ms);
        };

        for (const c of cases) bump(c.id, c.updatedAt);
        for (const e of evMax) bump(e.caseId, e._max.updatedAt);
        for (const w of witMax) bump(w.caseId, w._max.updatedAt);
        for (const s of skMax) bump(s.caseId, s._max.updatedAt);
        for (const s of susMax) bump(s.caseId, s._max.updatedAt);
      })()
    );
  }

  if (uniqueCriminalIds.length > 0) {
    tasks.push(
      (async () => {
        const [criminals, recMax, hitMax] = await Promise.all([
          prisma.criminal.findMany({
            where: { id: { in: uniqueCriminalIds } },
            select: { id: true, updatedAt: true },
          }),
          prisma.criminalRecord.groupBy({
            by: ["criminalId"],
            where: { criminalId: { in: uniqueCriminalIds } },
            _max: { updatedAt: true },
          }),
          prisma.surveillanceHit.groupBy({
            by: ["criminalId"],
            where: { criminalId: { in: uniqueCriminalIds } },
            _max: { createdAt: true },
          }),
        ]);

        const bump = (id: string, dt: Date | null | undefined) => {
          if (!dt) return;
          const ms = dt.getTime();
          if (ms > (criminalFreshness.get(id) ?? 0)) criminalFreshness.set(id, ms);
        };

        for (const c of criminals) bump(c.id, c.updatedAt);
        for (const r of recMax) bump(r.criminalId, r._max.updatedAt);
        for (const h of hitMax) bump(h.criminalId, h._max.createdAt);
      })()
    );
  }

  await Promise.all(tasks);
  return { caseFreshness, criminalFreshness };
}

function getDateWindow(
  range: ReportRangeKey,
  customFrom?: string,
  customTo?: string
): {
  start: Date;
  end: Date;
  granularity: "day" | "week" | "month";
  description: string;
} {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (range === "custom" && (customFrom || customTo)) {
    const start = customFrom
      ? new Date(customFrom)
      : new Date(now.getTime() - 30 * 86400000);
    const customEnd = customTo ? new Date(customTo) : now;
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(customEnd.getTime())) {
      start.setHours(0, 0, 0, 0);
      customEnd.setHours(23, 59, 59, 999);
      const days = Math.max(
        1,
        Math.ceil((customEnd.getTime() - start.getTime()) / 86400000)
      );
      const granularity = days <= 21 ? "day" : days <= 95 ? "week" : "month";
      return {
        start,
        end: customEnd,
        granularity,
        description: `Report activity from ${start.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })} to ${customEnd.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}.`,
      };
    }
  }

  switch (range) {
    case "7d": {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      return {
        start,
        end,
        granularity: "day",
        description: "Daily report generation and usage statistics (last 7 days).",
      };
    }
    case "30d": {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      start.setHours(0, 0, 0, 0);
      return {
        start,
        end,
        granularity: "week",
        description: "Weekly report generation and usage statistics (last 30 days).",
      };
    }
    case "3m": {
      const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      return {
        start,
        end,
        granularity: "month",
        description: "Monthly report generation and usage statistics (last 3 months).",
      };
    }
    case "6m": {
      const start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      return {
        start,
        end,
        granularity: "month",
        description: "Monthly report generation and usage statistics (last 6 months).",
      };
    }
    case "12m": {
      const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      return {
        start,
        end,
        granularity: "month",
        description: "Monthly report generation and usage statistics (last 12 months).",
      };
    }
    case "10m":
    default: {
      const start = new Date(now.getFullYear(), now.getMonth() - 9, 1);
      return {
        start,
        end,
        granularity: "month",
        description: "Monthly report generation and usage statistics.",
      };
    }
  }
}

function buildBuckets(
  start: Date,
  end: Date,
  granularity: "day" | "week" | "month"
): ReportsOverviewPoint[] {
  const buckets: ReportsOverviewPoint[] = [];
  if (granularity === "day") {
    const cur = new Date(start);
    while (cur <= end && buckets.length < 31) {
      const key = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}-${String(cur.getUTCDate()).padStart(2, "0")}`;
      buckets.push({
        key,
        label: cur.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        generated: 0,
        exported: 0,
        uniqueUsers: 0,
      });
      cur.setDate(cur.getDate() + 1);
    }
    return buckets;
  }

  if (granularity === "week") {
    const cur = new Date(start);
    let idx = 1;
    while (cur <= end && buckets.length < 16) {
      const key = `W-${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}-${String(cur.getUTCDate()).padStart(2, "0")}`;
      buckets.push({
        key,
        label: `Wk ${idx}`,
        generated: 0,
        exported: 0,
        uniqueUsers: 0,
      });
      cur.setDate(cur.getDate() + 7);
      idx += 1;
    }
    return buckets;
  }

  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cur <= end && buckets.length < 24) {
    const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`;
    buckets.push({
      key,
      label: cur.toLocaleDateString("en-US", { month: "short" }),
      generated: 0,
      exported: 0,
      uniqueUsers: 0,
    });
    cur.setMonth(cur.getMonth() + 1);
  }
  return buckets;
}

function getBucketKey(
  date: Date,
  start: Date,
  granularity: "day" | "week" | "month"
): string {
  if (granularity === "day") {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
      2,
      "0"
    )}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  if (granularity === "week") {
    const diffDays = Math.max(
      0,
      Math.floor((date.getTime() - start.getTime()) / 86400000)
    );
    const weekStart = new Date(
      start.getTime() + Math.floor(diffDays / 7) * 7 * 86400000
    );
    return `W-${weekStart.getUTCFullYear()}-${String(
      weekStart.getUTCMonth() + 1
    ).padStart(2, "0")}-${String(weekStart.getUTCDate()).padStart(2, "0")}`;
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Fetches live authorized Reports statistics directly from Neon PostgreSQL.
 */
export async function getReportsDashboardStats(
  range: ReportRangeKey = "10m",
  customFrom?: string,
  customTo?: string,
  actorRole = "INVESTIGATOR"
): Promise<ReportsDashboardStats> {
  const { start, end, granularity, description } = getDateWindow(
    range,
    customFrom,
    customTo
  );
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const cur30Start = new Date(now.getTime() - 30 * 86400000);
  const prev30Start = new Date(now.getTime() - 60 * 86400000);

  const [reports, exportLogs, authors] = await withDbRetry(() =>
    Promise.all([
      prisma.report.findMany({
        select: {
          id: true,
          title: true,
          content: true,
          fileUrl: true,
          authorId: true,
          createdAt: true,
          case: { select: { caseNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 1000,
      }),
      prisma.auditLog.findMany({
        where: {
          action: {
            in: [
              "REPORT_EXPORTED",
              "REPORT_DOWNLOADED",
              "CRIMINAL_DOSSIER_EXPORTED",
              "CRIMINAL_RAP_SHEET_EXPORTED",
            ],
          },
        },
        select: { userId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 2000,
      }),
      prisma.user.findMany({
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
    ])
  );

  const typeCounts = new Map<ForensicReportType, number>();
  for (const t of REPORT_TYPES) typeCounts.set(t, 0);

  let authorizedTotal = 0;
  let totalPrevMonth = 0;
  let generatedCur30 = 0;
  let generatedPrev30 = 0;
  let generatedToday = 0;
  let generatedThisMonth = 0;
  let archivedCount = 0;
  let failedCount = 0;
  let exportedCur30 = 0;
  let exportedPrev30 = 0;
  const activeUsersCur30 = new Set<string>();
  const activeUsersPrev30 = new Set<string>();
  const bucketUsers = new Map<string, Set<string>>();

  const buckets = buildBuckets(start, end, granularity);
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));

  for (const row of reports) {
    const env = parseReportEnvelope(row.content, {
      id: row.id,
      title: row.title,
      caseNumber: row.case.caseNumber,
      createdAt: row.createdAt,
      fileUrl: row.fileUrl,
    });
    if (!canAccessClassification(actorRole, env.classification)) continue;

    authorizedTotal += 1;
    typeCounts.set(env.type, (typeCounts.get(env.type) ?? 0) + 1);
    if (env.status === "ARCHIVED") archivedCount += 1;
    if (env.status === "FAILED") failedCount += 1;
    if (row.createdAt >= todayStart) generatedToday += 1;
    if (row.createdAt >= monthStart) generatedThisMonth += 1;

    if (row.createdAt < cur30Start) {
      totalPrevMonth += 1;
    }
    if (row.createdAt >= cur30Start) {
      generatedCur30 += 1;
      activeUsersCur30.add(row.authorId);
    } else if (row.createdAt >= prev30Start) {
      generatedPrev30 += 1;
      activeUsersPrev30.add(row.authorId);
    }

    if (row.createdAt >= start && row.createdAt <= end) {
      const bKey = getBucketKey(row.createdAt, start, granularity);
      const bucket = bucketMap.get(bKey);
      if (bucket) {
        bucket.generated += 1;
        if (!bucketUsers.has(bKey)) bucketUsers.set(bKey, new Set());
        bucketUsers.get(bKey)!.add(row.authorId);
      }
    }
  }

  for (const log of exportLogs) {
    if (log.createdAt >= cur30Start) {
      exportedCur30 += 1;
      if (log.userId) activeUsersCur30.add(log.userId);
    } else if (log.createdAt >= prev30Start) {
      exportedPrev30 += 1;
      if (log.userId) activeUsersPrev30.add(log.userId);
    }
    if (log.createdAt >= start && log.createdAt <= end) {
      const bKey = getBucketKey(log.createdAt, start, granularity);
      const bucket = bucketMap.get(bKey);
      if (bucket) {
        bucket.exported += 1;
        if (log.userId) {
          if (!bucketUsers.has(bKey)) bucketUsers.set(bKey, new Set());
          bucketUsers.get(bKey)!.add(log.userId);
        }
      }
    }
  }

  for (const b of buckets) {
    b.uniqueUsers = bucketUsers.get(b.key)?.size ?? 0;
  }

  const typeDistribution = REPORT_TYPES.map((type) => {
    const count = typeCounts.get(type) ?? 0;
    return {
      type,
      label:
        type === "CASE_REPORT"
          ? "Case Reports"
          : type === "SUSPECT_PROFILE"
          ? "Suspect Profiles"
          : type === "DATABASE_SEARCH"
          ? "Database Searches"
          : type === "ANALYTICS_REPORT"
          ? "Analytics Reports"
          : type === "EVIDENCE_REPORT"
          ? "Evidence Reports"
          : "Other",
      count,
      percentage:
        authorizedTotal > 0 ? Math.round((count / authorizedTotal) * 100) : 0,
      color: REPORT_TYPE_COLORS[type],
    };
  });

  if (authorizedTotal > 0) {
    const sumPct = typeDistribution.reduce((s, x) => s + x.percentage, 0);
    const diff = 100 - sumPct;
    if (diff !== 0) {
      const largest = [...typeDistribution].sort((a, b) => b.count - a.count)[0];
      if (largest) largest.percentage = Math.max(0, largest.percentage + diff);
    }
  }

  return {
    totalReports: computeSafeTrend(authorizedTotal, totalPrevMonth),
    reportsGenerated: computeSafeTrend(generatedCur30, generatedPrev30),
    reportsExported: computeSafeTrend(exportedCur30, exportedPrev30),
    activeUsers: computeSafeTrend(activeUsersCur30.size, activeUsersPrev30.size),
    overviewSeries: buckets,
    typeDistribution,
    range,
    granularity,
    rangeDescription: description,
    authors,
    generatedToday,
    generatedThisMonth,
    archivedCount,
    failedCount,
  };
}

/**
 * Returns paginated, filtered, sorted, confidentiality-scoped reports.
 */
export async function listReports(
  actor: SessionActor,
  params: ListReportsParams = {}
): Promise<{
  items: ReportListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
}> {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize || 5));

  const whereClause: {
    authorId?: string;
    caseId?: string;
    createdAt?: { gte?: Date; lte?: Date };
  } = {};

  if (params.authorId && params.authorId !== "ALL") {
    whereClause.authorId = params.authorId;
  }
  if (params.caseId && params.caseId !== "ALL") {
    whereClause.caseId = params.caseId;
  }
  if (params.from || params.to) {
    const rangeFilter = buildInclusiveDateRange(params.from, params.to);
    if (rangeFilter) whereClause.createdAt = rangeFilter;
  }

  const rows = await withDbRetry(() =>
    prisma.report.findMany({
      where: whereClause,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      select: REPORT_SELECT,
      take: 500,
    })
  );

  // Track lineage max version and collect IDs for batch freshness lookup
  const lineageMaxVersion = new Map<string, number>();
  const caseIds: string[] = [];
  const criminalIds: string[] = [];
  const parsedEnvs = new Map<string, StoredReportEnvelope>();

  for (const r of rows) {
    const env = parseReportEnvelope(r.content, {
      id: r.id,
      title: r.title,
      caseNumber: r.case.caseNumber,
      createdAt: r.createdAt,
      fileUrl: r.fileUrl,
    });
    parsedEnvs.set(r.id, env);
    const lKey = toLineageKey(r.id, env);
    if (env.version > (lineageMaxVersion.get(lKey) ?? 0)) {
      lineageMaxVersion.set(lKey, env.version);
    }
    if (env.scope === "CRIMINAL" && env.relatedRecordId) {
      criminalIds.push(env.relatedRecordId);
    } else if (env.scope === "CASE") {
      caseIds.push(r.caseId);
    }
  }

  const { caseFreshness, criminalFreshness } = await computeFreshnessMaps(
    caseIds,
    criminalIds
  );

  const q = params.q?.trim().toLowerCase() || "";
  const typeFilter = params.type && params.type !== "ALL" ? params.type : "";
  const statusFilter =
    params.status && params.status !== "ALL" ? params.status : "";
  const classFilter =
    params.classification && params.classification !== "ALL"
      ? params.classification
      : "";

  let items = rows
    .map(
      (r) =>
        mapRowToItems(r, actor, lineageMaxVersion, caseFreshness, criminalFreshness)
          .list
    )
    .filter((item) => canAccessClassification(actor.role, item.classification));

  if (q) {
    items = items.filter(
      (i) =>
        i.reportNumber.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        (i.relatedCaseNumber || "").toLowerCase().includes(q) ||
        (i.relatedRecordLabel || "").toLowerCase().includes(q) ||
        i.generatedByName.toLowerCase().includes(q)
    );
  }
  if (typeFilter) {
    items = items.filter((i) => i.type === typeFilter);
  }
  if (statusFilter) {
    items = items.filter((i) => i.status === statusFilter);
  }
  if (classFilter) {
    items = items.filter((i) => i.classification === classFilter);
  }

  const dir = params.order === "asc" ? 1 : -1;
  const sortKey = params.sort || "date";
  items.sort((a, b) => {
    if (sortKey === "title") return a.title.localeCompare(b.title) * dir;
    if (sortKey === "status") return a.status.localeCompare(b.status) * dir;
    if (sortKey === "type") return a.type.localeCompare(b.type) * dir;
    if (sortKey === "updated") {
      return (
        (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir
      );
    }
    return (
      (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir
    );
  });

  const totalCount = items.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, pageCount);
  const startIdx = (safePage - 1) * pageSize;

  return {
    items: items.slice(startIdx, startIdx + pageSize),
    totalCount,
    page: safePage,
    pageSize,
    pageCount,
  };
}

export async function getReportDetail(
  reportId: string,
  actor: SessionActor,
  options?: { auditView?: boolean }
): Promise<ReportDetailItem | null> {
  const row = await withDbRetry(() =>
    prisma.report.findUnique({
      where: { id: reportId },
      select: REPORT_SELECT,
    })
  );
  if (!row) return null;

  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });

  if (!canAccessClassification(actor.role, env.classification)) {
    return null;
  }

  // Fetch lineage siblings sharing the same caseId to build version history safely
  const rootId = toLineageKey(row.id, env);
  const candidates = await withDbRetry(() =>
    prisma.report.findMany({
      where: { caseId: row.caseId },
      orderBy: { createdAt: "desc" },
      select: REPORT_SELECT,
      take: 100,
    })
  );

  const versionHistory: ReportVersionSummary[] = [];
  let maxVersion = env.version;

  for (const cand of candidates) {
    const cEnv = parseReportEnvelope(cand.content, {
      id: cand.id,
      title: cand.title,
      caseNumber: cand.case.caseNumber,
      createdAt: cand.createdAt,
      fileUrl: cand.fileUrl,
    });
    const cRoot = toLineageKey(cand.id, cEnv);
    if (cRoot !== rootId) continue;
    if (!canAccessClassification(actor.role, cEnv.classification)) continue;
    if (cEnv.version > maxVersion) maxVersion = cEnv.version;
    versionHistory.push({
      id: cand.id,
      reportNumber: cEnv.reportNumber,
      version: cEnv.version,
      status: cEnv.status,
      format: cEnv.format,
      createdAt: cand.createdAt.toISOString(),
      generatedByName: cand.author.name,
      sourceDataTimestamp: cEnv.sourceDataTimestamp || cand.createdAt.toISOString(),
      sha256Hash: cEnv.sha256Hash,
    });
  }
  versionHistory.sort((a, b) => b.version - a.version);

  const lineageMaxVersion = new Map([[rootId, maxVersion]]);
  const { caseFreshness, criminalFreshness } = await computeFreshnessMaps(
    env.scope === "CASE" ? [row.caseId] : [],
    env.scope === "CRIMINAL" && env.relatedRecordId ? [env.relatedRecordId] : []
  );

  const mapped = mapRowToItems(
    row,
    actor,
    lineageMaxVersion,
    caseFreshness,
    criminalFreshness
  ).detail;
  mapped.versionHistory = versionHistory;

  if (options?.auditView) {
    void recordAuditLogAction({
      caseId: row.caseId,
      caseNumber: row.case.caseNumber,
      action: "REPORT_VIEWED",
      entityType: "Report",
      entityId: row.id,
      details: { reportNumber: env.reportNumber, version: env.version },
    });
  }

  return mapped;
}

export async function searchRelatedRecords(
  type: ForensicReportType,
  query: string,
  page = 1,
  pageSize = 20
): Promise<{
  records: Array<{
    id: string;
    label: string;
    subtitle: string;
    kind: "case" | "criminal" | "system";
  }>;
  totalCount: number;
  hasMore: boolean;
}> {
  const q = query.trim();
  const safePage = Math.max(1, page);
  const safeSize = Math.min(50, Math.max(5, pageSize));
  const skip = (safePage - 1) * safeSize;

  if (type === "SUSPECT_PROFILE") {
    const where = q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" as const } },
            { lastName: { contains: q, mode: "insensitive" as const } },
            { criminalId: { contains: q, mode: "insensitive" as const } },
            { alias: { contains: q, mode: "insensitive" as const } },
            { lastKnownLocation: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : undefined;

    const [criminals, totalCount] = await withDbRetry(() =>
      Promise.all([
        prisma.criminal.findMany({
          where,
          select: {
            id: true,
            criminalId: true,
            firstName: true,
            lastName: true,
            status: true,
            riskLevel: true,
          },
          orderBy: { updatedAt: "desc" },
          skip,
          take: safeSize,
        }),
        prisma.criminal.count({ where }),
      ])
    );

    return {
      records: criminals.map((c) => ({
        id: c.id,
        label: `${c.firstName} ${c.lastName} (${c.criminalId})`,
        subtitle: `${c.status} · ${c.riskLevel} risk`,
        kind: "criminal" as const,
      })),
      totalCount,
      hasMore: skip + criminals.length < totalCount,
    };
  }

  const caseWhere = q
    ? {
        OR: [
          { caseNumber: { contains: q, mode: "insensitive" as const } },
          { title: { contains: q, mode: "insensitive" as const } },
          { description: { contains: q, mode: "insensitive" as const } },
          {
            assignedTo: {
              name: { contains: q, mode: "insensitive" as const },
            },
          },
          {
            evidences: {
              some: {
                OR: [
                  { fileName: { contains: q, mode: "insensitive" as const } },
                  { title: { contains: q, mode: "insensitive" as const } },
                  { id: { contains: q, mode: "insensitive" as const } },
                ],
              },
            },
          },
        ],
      }
    : undefined;

  if (
    type === "DATABASE_SEARCH" ||
    type === "ANALYTICS_REPORT" ||
    type === "SYSTEM_ACTIVITY"
  ) {
    const baseOption = {
      id: "SYSTEM_ALL",
      label: "All Authorized Records",
      subtitle: "System-wide authorized snapshot",
      kind: "system" as const,
    };
    const [cases, totalCount] = await withDbRetry(() =>
      Promise.all([
        prisma.case.findMany({
          where: caseWhere,
          select: {
            id: true,
            caseNumber: true,
            title: true,
            status: true,
            assignedTo: { select: { name: true } },
          },
          orderBy: { updatedAt: "desc" },
          skip,
          take: safeSize,
        }),
        prisma.case.count({ where: caseWhere }),
      ])
    );

    const mappedCases = cases.map((c) => ({
      id: c.id,
      label: `${c.caseNumber} — ${c.title}`,
      subtitle: `${c.status.replaceAll("_", " ")} · ${c.assignedTo.name}`,
      kind: "case" as const,
    }));

    return {
      records: safePage === 1 ? [baseOption, ...mappedCases] : mappedCases,
      totalCount: totalCount + 1,
      hasMore: skip + cases.length < totalCount,
    };
  }

  // CASE_REPORT and EVIDENCE_REPORT
  const [cases, totalCount] = await withDbRetry(() =>
    Promise.all([
      prisma.case.findMany({
        where: caseWhere,
        select: {
          id: true,
          caseNumber: true,
          title: true,
          status: true,
          priority: true,
          assignedTo: { select: { name: true } },
        },
        orderBy: { updatedAt: "desc" },
        skip,
        take: safeSize,
      }),
      prisma.case.count({ where: caseWhere }),
    ])
  );

  return {
    records: cases.map((c) => ({
      id: c.id,
      label: `${c.caseNumber} — ${c.title}`,
      subtitle: `${c.status.replaceAll("_", " ")} · ${c.priority} · ${c.assignedTo.name}`,
      kind: "case" as const,
    })),
    totalCount,
    hasMore: skip + cases.length < totalCount,
  };
}

/**
 * Returns live database record counts per report section for the selected record,
 * report type, and optional inclusive date range.
 */
export async function getRelatedRecordSummary(
  type: ForensicReportType,
  recordId: string,
  dateFrom?: string | null,
  dateTo?: string | null
): Promise<RelatedRecordSummary | null> {
  const dateFilter = buildInclusiveDateRange(dateFrom, dateTo);

  if (type === "SUSPECT_PROFILE" && recordId && recordId !== "SYSTEM_ALL") {
    const criminal = await prisma.criminal.findFirst({
      where: { OR: [{ id: recordId }, { criminalId: recordId }] },
      select: {
        id: true,
        criminalId: true,
        firstName: true,
        lastName: true,
        riskLevel: true,
        updatedAt: true,
        _count: {
          select: {
            caseLinks: true,
          },
        },
      },
    });
    if (!criminal) return null;

    const [recordsCount, recResCount, evCount, hitCount, latestRec] =
      await Promise.all([
        prisma.criminalRecord.count({
          where: {
            criminalId: criminal.id,
            ...(dateFilter ? { incidentDate: dateFilter } : {}),
          },
        }),
        prisma.recognitionResult.count({
          where: {
            criminalId: criminal.id,
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
        }),
        prisma.evidence.count({
          where: {
            criminalId: criminal.id,
            ...(dateFilter ? { uploadedAt: dateFilter } : {}),
          },
        }),
        prisma.surveillanceHit.count({
          where: {
            criminalId: criminal.id,
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
        }),
        prisma.criminalRecord.findFirst({
          where: { criminalId: criminal.id },
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
      ]);

    const label = `${criminal.firstName} ${criminal.lastName} (${criminal.criminalId})`;
    return {
      recordId: criminal.id,
      label,
      caseNumber: null,
      suggestedTitle: buildSuggestedReportTitle(type, label),
      sourceDataTimestamp: maxTimestamp(criminal.updatedAt, latestRec?.updatedAt),
      minClassification: getMinimumClassificationForSource({
        criminalRiskLevel: criminal.riskLevel,
      }),
      hasProtectedWitness: false,
      counts: {
        executive_summary: 1,
        suspect_information: 1 + recordsCount,
        case_information: criminal._count.caseLinks,
        forensic_analysis: recResCount + hitCount,
        attachments: evCount,
        conclusion: 1,
      },
    };
  }

  if (
    recordId === "SYSTEM_ALL" ||
    (!recordId &&
      (type === "DATABASE_SEARCH" ||
        type === "ANALYTICS_REPORT" ||
        type === "SYSTEM_ACTIVITY"))
  ) {
    const [caseCount, criminalCount, auditCount, sketchCount, latestCase] =
      await Promise.all([
        prisma.case.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.criminal.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.auditLog.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.sketch.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.case.findFirst({
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
      ]);

    return {
      recordId: "SYSTEM_ALL",
      label: "All Authorized Records",
      caseNumber: null,
      suggestedTitle: buildSuggestedReportTitle(type, null),
      sourceDataTimestamp: maxTimestamp(latestCase?.updatedAt),
      minClassification: "INTERNAL",
      hasProtectedWitness: false,
      counts: {
        executive_summary: caseCount + criminalCount,
        suspect_information: criminalCount,
        forensic_analysis: sketchCount,
        investigation_timeline: auditCount,
        activity_logs: auditCount,
        conclusion: 1,
      },
    };
  }

  if (!recordId) return null;

  const dbCase = await prisma.case.findFirst({
    where: { OR: [{ id: recordId }, { caseNumber: recordId }] },
    select: {
      id: true,
      caseNumber: true,
      title: true,
      priority: true,
      updatedAt: true,
    },
  });
  if (!dbCase) return null;

  const [
    evidenceCount,
    witnessCount,
    protectedWitnessCount,
    suspectCount,
    sketchCount,
    auditCount,
    inquiryCount,
    latestEv,
    latestWit,
    latestSk,
  ] = await Promise.all([
    prisma.evidence.count({
      where: {
        caseId: dbCase.id,
        ...(dateFilter ? { uploadedAt: dateFilter } : {}),
      },
    }),
    prisma.witness.count({
      where: {
        caseId: dbCase.id,
        ...(dateFilter ? { interviewDate: dateFilter } : {}),
      },
    }),
    prisma.witness.count({
      where: { caseId: dbCase.id, isProtected: true },
    }),
    prisma.caseSuspect.count({
      where: {
        caseId: dbCase.id,
        ...(dateFilter ? { addedAt: dateFilter } : {}),
      },
    }),
    prisma.sketch.count({
      where: {
        caseId: dbCase.id,
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
    }),
    prisma.auditLog.count({
      where: {
        OR: [{ entityId: dbCase.id }, { entityId: dbCase.caseNumber }],
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
    }),
    prisma.witnessInquiryLog.count({
      where: {
        witness: { caseId: dbCase.id },
        ...(dateFilter ? { inquiryDate: dateFilter } : {}),
      },
    }),
    prisma.evidence.findFirst({
      where: { caseId: dbCase.id },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.witness.findFirst({
      where: { caseId: dbCase.id },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.sketch.findFirst({
      where: { caseId: dbCase.id },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
  ]);

  const label = `${dbCase.caseNumber} — ${dbCase.title}`;
  return {
    recordId: dbCase.id,
    label,
    caseNumber: dbCase.caseNumber,
    suggestedTitle: buildSuggestedReportTitle(type, label),
    sourceDataTimestamp: maxTimestamp(
      dbCase.updatedAt,
      latestEv?.updatedAt,
      latestWit?.updatedAt,
      latestSk?.updatedAt
    ),
    minClassification: getMinimumClassificationForSource({
      casePriority: dbCase.priority,
      hasProtectedWitness: protectedWitnessCount > 0,
    }),
    hasProtectedWitness: protectedWitnessCount > 0,
    counts: {
      executive_summary: 1,
      case_information: 1,
      investigation_details: 1 + inquiryCount,
      investigation_timeline: auditCount,
      suspect_information: suspectCount,
      evidence_details: evidenceCount,
      forensic_analysis: sketchCount,
      witness_statements: witnessCount,
      attachments: evidenceCount,
      activity_logs: auditCount,
      conclusion: 1,
    },
  };
}

async function generateNextReportNumber(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const existing = await prisma.report.findMany({
    select: { content: true },
    orderBy: { createdAt: "desc" },
    take: 250,
  });
  let maxSeq = 0;
  for (const r of existing) {
    const m = r.content.match(/"reportNumber"\s*:\s*"RPT-\d{4}-(\d+)"/);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const next = Math.max(maxSeq + 1, existing.length + 1);
  return `RPT-${year}-${String(next).padStart(3, "0")}`;
}

async function compileReportSections(
  input: GenerateReportInput,
  anchorCaseId: string
): Promise<{
  sections: ReportSectionSnapshot[];
  sectionCounts: Partial<Record<ReportSectionId, number>>;
  description: string;
  relatedCaseNumber: string | null;
  relatedRecordLabel: string | null;
  scope: "CASE" | "CRIMINAL" | "SYSTEM";
  isAiGenerated: boolean;
  sourceDataTimestamp: string;
  minClassification: ForensicReportClassification;
}> {
  const included = new Set(input.includedSections);
  const sections: ReportSectionSnapshot[] = [];
  const sectionCounts: Partial<Record<ReportSectionId, number>> = {};
  let description = "";
  let relatedCaseNumber: string | null = null;
  let relatedRecordLabel: string | null = null;
  let scope: "CASE" | "CRIMINAL" | "SYSTEM" = "CASE";
  let isAiGenerated = false;
  let minClassification: ForensicReportClassification = "INTERNAL";

  const dateFilter = buildInclusiveDateRange(input.dateFrom, input.dateTo);
  const windowLabel =
    input.dateFrom || input.dateTo
      ? ` (${input.dateFrom || "start"} to ${input.dateTo || "present"})`
      : "";

  if (input.type === "SUSPECT_PROFILE" && input.relatedRecordId) {
    scope = "CRIMINAL";
    const criminal = await prisma.criminal.findFirst({
      where: {
        OR: [{ id: input.relatedRecordId }, { criminalId: input.relatedRecordId }],
      },
      include: {
        caseLinks: {
          include: {
            case: { select: { caseNumber: true, title: true, status: true } },
          },
          orderBy: { addedAt: "desc" },
          take: 25,
        },
        records: {
          where: dateFilter ? { incidentDate: dateFilter } : undefined,
          orderBy: { incidentDate: "desc" },
          take: 50,
        },
        recognitionResults: {
          where: dateFilter ? { createdAt: dateFilter } : undefined,
          orderBy: { createdAt: "desc" },
          take: 25,
        },
        surveillanceHits: {
          where: dateFilter ? { createdAt: dateFilter } : undefined,
          orderBy: { createdAt: "desc" },
          take: 25,
        },
        evidences: {
          where: dateFilter ? { uploadedAt: dateFilter } : undefined,
          select: {
            id: true,
            fileName: true,
            category: true,
            sha256Hash: true,
            uploadedAt: true,
            storageKey: true,
          },
          orderBy: { uploadedAt: "desc" },
          take: 50,
        },
      },
    });
    if (!criminal) throw new Error("Selected suspect record not found.");

    relatedRecordLabel = `${criminal.firstName} ${criminal.lastName} (${criminal.criminalId})`;
    relatedCaseNumber = criminal.caseLinks[0]?.case.caseNumber || null;
    description = `Authorized subject profile for ${criminal.firstName} ${criminal.lastName}${windowLabel}.`;
    minClassification = getMinimumClassificationForSource({
      criminalRiskLevel: criminal.riskLevel,
    });

    const sourceDataTimestamp = maxTimestamp(
      criminal.updatedAt,
      criminal.records[0]?.updatedAt,
      criminal.surveillanceHits[0]?.createdAt,
      criminal.evidences[0]?.uploadedAt
    );

    if (included.has("executive_summary")) {
      sectionCounts.executive_summary = 1;
      sections.push({
        id: "executive_summary",
        title: "Executive Summary",
        sourceKind: "verified_record",
        itemCount: 1,
        summary: `Subject profile snapshot for ${criminal.firstName} ${criminal.lastName} (${criminal.criminalId})${windowLabel}. Linked cases: ${criminal.caseLinks.length}; recorded offenses in range: ${criminal.records.length}; evidence items: ${criminal.evidences.length}; AI similarity matches: ${criminal.recognitionResults.length}.`,
      });
    }
    if (included.has("suspect_information")) {
      sectionCounts.suspect_information = 1 + criminal.records.length;
      sections.push({
        id: "suspect_information",
        title: "Suspect Information",
        sourceKind: "verified_record",
        itemCount: 1 + criminal.records.length,
        summary:
          criminal.records.length > 0
            ? `Identity attributes and ${criminal.records.length} recorded offense entry(ies)${windowLabel}.`
            : "Identity attributes stored in the Forensix Criminal Database. No offense entries matched the selected date range.",
        rows: [
          { label: "Full Name", value: `${criminal.firstName} ${criminal.lastName}` },
          { label: "Subject Code", value: criminal.criminalId },
          { label: "Alias", value: criminal.alias || "None recorded" },
          { label: "Status", value: criminal.status },
          { label: "Risk Level", value: criminal.riskLevel },
          { label: "Last Known Location", value: criminal.lastKnownLocation || "Not recorded" },
        ],
        table:
          criminal.records.length > 0
            ? {
                columns: ["Court Case #", "Offence", "Status", "Incident Date", "Location"],
                rows: criminal.records.map((r) => [
                  r.courtCaseNumber,
                  r.offenceType,
                  r.status,
                  r.incidentDate.toISOString().slice(0, 10),
                  r.location || "Not recorded",
                ]),
              }
            : undefined,
      });
    }
    if (included.has("case_information")) {
      sectionCounts.case_information = criminal.caseLinks.length;
      sections.push({
        id: "case_information",
        title: "Linked Case Information",
        sourceKind: "verified_record",
        itemCount: criminal.caseLinks.length,
        summary:
          criminal.caseLinks.length > 0
            ? `${criminal.caseLinks.length} linked case record(s).`
            : "No linked cases recorded for this subject.",
        table:
          criminal.caseLinks.length > 0
            ? {
                columns: ["Case #", "Title", "Status", "Role"],
                rows: criminal.caseLinks.map((cl) => [
                  cl.case.caseNumber,
                  cl.case.title,
                  cl.case.status.replaceAll("_", " "),
                  cl.role.replaceAll("_", " "),
                ]),
              }
            : undefined,
      });
    }
    if (included.has("forensic_analysis")) {
      const totalAi = criminal.recognitionResults.length + criminal.surveillanceHits.length;
      sectionCounts.forensic_analysis = totalAi;
      if (totalAi > 0) isAiGenerated = true;
      const rows: string[][] = [];
      for (const rr of criminal.recognitionResults) {
        const pct = rr.matchScore <= 1 ? Math.round(rr.matchScore * 100) : Math.round(rr.matchScore);
        rows.push(["Recognition Match", rr.id.slice(0, 8), `${pct}%`, rr.status, rr.createdAt.toISOString().slice(0, 10)]);
      }
      for (const h of criminal.surveillanceHits) {
        const pct = h.confidenceScore <= 1 ? Math.round(h.confidenceScore * 100) : Math.round(h.confidenceScore);
        rows.push(["Surveillance Hit", h.sensorId, `${pct}%`, h.status, h.createdAt.toISOString().slice(0, 10)]);
      }
      sections.push({
        id: "forensic_analysis",
        title: "AI-Assisted Findings",
        sourceKind: "ai_analysis",
        itemCount: totalAi,
        summary:
          totalAi > 0
            ? `${totalAi} AI-assisted similarity/detection record(s)${windowLabel}. Requires independent human investigator verification.`
            : `No AI-assisted matches or surveillance hits recorded${windowLabel}.`,
        table:
          rows.length > 0
            ? { columns: ["Type", "Reference", "Confidence", "Status", "Recorded"], rows }
            : undefined,
      });
    }
    if (included.has("attachments")) {
      sectionCounts.attachments = criminal.evidences.length;
      sections.push({
        id: "attachments",
        title: "Attachments & References",
        sourceKind: "verified_record",
        itemCount: criminal.evidences.length,
        summary:
          criminal.evidences.length > 0
            ? `${criminal.evidences.length} evidence attachment(s) linked to this subject${windowLabel}.`
            : `No evidence attachments linked to this subject${windowLabel}.`,
        table:
          criminal.evidences.length > 0
            ? {
                columns: ["File", "Category", "SHA-256 (prefix)", "Uploaded"],
                rows: criminal.evidences.map((ev) => [
                  ev.fileName,
                  ev.category || "DOCUMENT",
                  ev.sha256Hash.slice(0, 16),
                  ev.uploadedAt.toISOString().slice(0, 10),
                ]),
              }
            : undefined,
      });
    }
    if (included.has("conclusion")) {
      sectionCounts.conclusion = 1;
      sections.push({
        id: "conclusion",
        title: "Conclusion",
        sourceKind: "verified_record",
        itemCount: 1,
        summary: `Subject status is currently recorded as "${criminal.status}" (${criminal.riskLevel} risk). This report compiles authorized database records only and does not determine guilt or legal responsibility.`,
      });
    }

    return {
      sections,
      sectionCounts,
      description,
      relatedCaseNumber,
      relatedRecordLabel,
      scope,
      isAiGenerated,
      sourceDataTimestamp,
      minClassification,
    };
  }

  if (
    input.type === "DATABASE_SEARCH" ||
    input.type === "ANALYTICS_REPORT" ||
    input.type === "SYSTEM_ACTIVITY"
  ) {
    scope =
      input.relatedRecordId && input.relatedRecordId !== "SYSTEM_ALL"
        ? "CASE"
        : "SYSTEM";
    const [caseCount, criminalCount, evidenceCount, sketchCount, auditLogs, latestCase] =
      await Promise.all([
        prisma.case.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.criminal.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.evidence.count({
          where: dateFilter ? { uploadedAt: dateFilter } : undefined,
        }),
        prisma.sketch.count({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
        }),
        prisma.auditLog.findMany({
          where: dateFilter ? { createdAt: dateFilter } : undefined,
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        }),
        prisma.case.findFirst({
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
      ]);

    const seenIds = new Set<string>();
    const uniqueLogs = auditLogs.filter((l) => {
      if (seenIds.has(l.id)) return false;
      seenIds.add(l.id);
      return true;
    });

    description =
      input.type === "DATABASE_SEARCH"
        ? `Database summary across ${criminalCount} subject record(s) and ${caseCount} case(s)${windowLabel}.`
        : input.type === "ANALYTICS_REPORT"
        ? `Aggregated platform metrics for ${caseCount} case(s), ${evidenceCount} evidence item(s), and ${sketchCount} sketch(es)${windowLabel}.`
        : `System activity audit log summary (${uniqueLogs.length} entries)${windowLabel}.`;
    relatedRecordLabel = "All Authorized Records";
    const sourceDataTimestamp = maxTimestamp(
      latestCase?.updatedAt,
      uniqueLogs[0]?.createdAt
    );

    if (included.has("executive_summary")) {
      sectionCounts.executive_summary = 1;
      sections.push({
        id: "executive_summary",
        title: "Executive Summary",
        sourceKind: "verified_record",
        itemCount: 1,
        summary: description,
        rows: [
          { label: "Cases in range", value: String(caseCount) },
          { label: "Criminal Profiles in range", value: String(criminalCount) },
          { label: "Evidence Items in range", value: String(evidenceCount) },
          { label: "Composite Sketches in range", value: String(sketchCount) },
          { label: "Audit Log Entries in range", value: String(uniqueLogs.length) },
        ],
      });
    }
    if (included.has("activity_logs") || included.has("investigation_timeline")) {
      const id: ReportSectionId = included.has("activity_logs")
        ? "activity_logs"
        : "investigation_timeline";
      sectionCounts[id] = uniqueLogs.length;
      sections.push({
        id,
        title: id === "activity_logs" ? "Activity Logs" : "Investigation Timeline",
        sourceKind: "verified_record",
        itemCount: uniqueLogs.length,
        summary:
          uniqueLogs.length > 0
            ? `Most recent ${uniqueLogs.length} deduplicated audit entries${windowLabel}.`
            : `No audit entries recorded${windowLabel}.`,
        table:
          uniqueLogs.length > 0
            ? {
                columns: ["Timestamp (UTC)", "Actor", "Action", "Entity Type", "Entity Ref"],
                rows: uniqueLogs.map((l) => [
                  l.createdAt.toISOString().slice(0, 19).replace("T", " "),
                  l.user?.name || "System",
                  l.action,
                  l.entityType,
                  l.entityId ? l.entityId.slice(0, 12) : "—",
                ]),
              }
            : undefined,
      });
    }
    if (included.has("suspect_information")) {
      const criminals = await prisma.criminal.findMany({
        where: dateFilter ? { createdAt: dateFilter } : undefined,
        select: {
          criminalId: true,
          firstName: true,
          lastName: true,
          status: true,
          riskLevel: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      sectionCounts.suspect_information = criminals.length;
      sections.push({
        id: "suspect_information",
        title: "Criminal Database Snapshot",
        sourceKind: "verified_record",
        itemCount: criminals.length,
        summary:
          criminals.length > 0
            ? `Showing ${criminals.length} authorized subject record(s)${windowLabel}.`
            : `No subject records created${windowLabel}.`,
        table:
          criminals.length > 0
            ? {
                columns: ["Subject ID", "Name", "Status", "Risk Level"],
                rows: criminals.map((c) => [
                  c.criminalId,
                  `${c.firstName} ${c.lastName}`,
                  c.status,
                  c.riskLevel,
                ]),
              }
            : undefined,
      });
    }
    if (included.has("forensic_analysis")) {
      sectionCounts.forensic_analysis = sketchCount;
      if (sketchCount > 0) isAiGenerated = true;
      sections.push({
        id: "forensic_analysis",
        title: "AI-Assisted Findings",
        sourceKind: "ai_analysis",
        itemCount: sketchCount,
        summary: `${sketchCount} AI-generated composite sketch(es) logged${windowLabel}. All AI-assisted imagery requires human verification.`,
      });
    }
    if (included.has("conclusion")) {
      sectionCounts.conclusion = 1;
      sections.push({
        id: "conclusion",
        title: "Conclusion",
        sourceKind: "verified_record",
        itemCount: 1,
        summary: `Authorized snapshot compiled across ${caseCount} case(s) and ${criminalCount} subject record(s)${windowLabel}.`,
      });
    }

    return {
      sections,
      sectionCounts,
      description,
      relatedCaseNumber,
      relatedRecordLabel,
      scope,
      isAiGenerated,
      sourceDataTimestamp,
      minClassification,
    };
  }

  // CASE_REPORT & EVIDENCE_REPORT
  const dbCase = await prisma.case.findUnique({
    where: { id: anchorCaseId },
    include: {
      assignedTo: { select: { name: true, email: true, role: true } },
      evidences: {
        where: dateFilter ? { uploadedAt: dateFilter } : undefined,
        orderBy: { uploadedAt: "desc" },
        select: {
          id: true,
          fileName: true,
          title: true,
          category: true,
          status: true,
          fileSize: true,
          storageKey: true,
          sha256Hash: true,
          uploadedAt: true,
          updatedAt: true,
        },
        take: 100,
      },
      witnesses: {
        where: dateFilter ? { interviewDate: dateFilter } : undefined,
        orderBy: { interviewDate: "desc" },
        select: {
          id: true,
          name: true,
          witnessType: true,
          isProtected: true,
          statement: true,
          interviewDate: true,
          updatedAt: true,
          inquiries: {
            where: dateFilter ? { inquiryDate: dateFilter } : undefined,
            orderBy: { inquiryDate: "desc" },
            select: {
              id: true,
              contactMethod: true,
              purpose: true,
              notes: true,
              outcome: true,
              inquiryDate: true,
            },
            take: 10,
          },
        },
        take: 50,
      },
      suspects: {
        where: dateFilter ? { addedAt: dateFilter } : undefined,
        include: {
          criminal: {
            select: {
              criminalId: true,
              firstName: true,
              lastName: true,
              status: true,
              riskLevel: true,
            },
          },
        },
        orderBy: { addedAt: "desc" },
        take: 50,
      },
      sketches: {
        where: dateFilter ? { createdAt: dateFilter } : undefined,
        select: {
          id: true,
          description: true,
          createdAt: true,
          updatedAt: true,
          recognitionResults: {
            select: { id: true, matchScore: true, status: true },
            take: 5,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      },
    },
  });

  if (!dbCase) {
    throw new Error("Target case record was not found.");
  }

  const protectedWitnessExists = dbCase.witnesses.some((w) => w.isProtected);
  minClassification = getMinimumClassificationForSource({
    casePriority: dbCase.priority,
    hasProtectedWitness: protectedWitnessExists,
  });

  const evidenceIds = dbCase.evidences.map((e) => e.id);
  const logs =
    included.has("investigation_timeline") || included.has("activity_logs")
      ? await prisma.auditLog.findMany({
          where: {
            OR: [
              { entityId: dbCase.id },
              { entityId: dbCase.caseNumber },
              ...(evidenceIds.length > 0 ? [{ entityId: { in: evidenceIds } }] : []),
            ],
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        })
      : [];

  const seenLogIds = new Set<string>();
  const uniqueLogs = logs.filter((l) => {
    if (seenLogIds.has(l.id)) return false;
    seenLogIds.add(l.id);
    return true;
  });

  const sourceDataTimestamp = maxTimestamp(
    dbCase.updatedAt,
    dbCase.evidences[0]?.updatedAt,
    dbCase.witnesses[0]?.updatedAt,
    dbCase.sketches[0]?.updatedAt,
    uniqueLogs[0]?.createdAt
  );

  relatedCaseNumber = dbCase.caseNumber;
  relatedRecordLabel = `${dbCase.caseNumber} — ${dbCase.title}`;
  description =
    input.type === "EVIDENCE_REPORT"
      ? `Verified evidence inventory for ${dbCase.caseNumber} (${dbCase.evidences.length} items)${windowLabel}.`
      : `Case investigation record for ${dbCase.caseNumber} (${dbCase.title})${windowLabel}.`;

  if (included.has("executive_summary")) {
    sectionCounts.executive_summary = 1;
    sections.push({
      id: "executive_summary",
      title: "Executive Summary",
      sourceKind: "verified_record",
      itemCount: 1,
      summary: `Case ${dbCase.caseNumber} ("${dbCase.title}") is currently ${dbCase.status.replaceAll(
        "_",
        " "
      )} at ${dbCase.priority} priority${windowLabel}. Evidence in range: ${
        dbCase.evidences.length
      }; linked suspects: ${dbCase.suspects.length}; witnesses: ${
        dbCase.witnesses.length
      }; composite sketches: ${dbCase.sketches.length}.`,
    });
  }
  if (included.has("case_information")) {
    sectionCounts.case_information = 1;
    sections.push({
      id: "case_information",
      title: "Case Information",
      sourceKind: "verified_record",
      itemCount: 1,
      summary: "Core case identification metadata (preserved regardless of date filter).",
      rows: [
        { label: "Case Number", value: dbCase.caseNumber },
        { label: "Title", value: dbCase.title },
        { label: "Status", value: dbCase.status.replaceAll("_", " ") },
        { label: "Priority", value: dbCase.priority },
        {
          label: "Assigned Officer",
          value: `${dbCase.assignedTo.name} (${dbCase.assignedTo.email})`,
        },
        { label: "Registered", value: dbCase.createdAt.toISOString().slice(0, 10) },
        { label: "Last Updated", value: dbCase.updatedAt.toISOString().slice(0, 10) },
      ],
    });
  }
  if (included.has("investigation_details")) {
    const inquiryRows: string[][] = [];
    for (const w of dbCase.witnesses) {
      for (const inq of w.inquiries) {
        inquiryRows.push([
          inq.inquiryDate.toISOString().slice(0, 10),
          w.isProtected ? "Protected Witness" : w.name,
          inq.contactMethod,
          inq.purpose,
          inq.outcome || "No outcome recorded",
        ]);
      }
    }
    sectionCounts.investigation_details = 1 + inquiryRows.length;
    sections.push({
      id: "investigation_details",
      title: "Investigation Details",
      sourceKind: "verified_record",
      itemCount: 1 + inquiryRows.length,
      summary: dbCase.description || "No case narrative recorded in the database.",
      table:
        inquiryRows.length > 0
          ? {
              columns: ["Date", "Witness", "Method", "Purpose", "Outcome"],
              rows: inquiryRows,
            }
          : undefined,
    });
  }
  if (included.has("evidence_details")) {
    sectionCounts.evidence_details = dbCase.evidences.length;
    sections.push({
      id: "evidence_details",
      title: "Evidence Summary & Integrity",
      sourceKind: "verified_record",
      itemCount: dbCase.evidences.length,
      summary:
        dbCase.evidences.length > 0
          ? `${dbCase.evidences.length} exhibit record(s) linked to ${dbCase.caseNumber}${windowLabel}. Original evidence remains unchanged in private storage.`
          : `No evidence items recorded for ${dbCase.caseNumber}${windowLabel}.`,
      table:
        dbCase.evidences.length > 0
          ? {
              columns: ["Exhibit", "Category", "Status", "SHA-256 (prefix)", "Logged"],
              rows: dbCase.evidences.map((ev) => [
                ev.title || ev.fileName,
                ev.category || "DOCUMENT",
                ev.status || "VERIFIED",
                ev.sha256Hash.slice(0, 16),
                ev.uploadedAt.toISOString().slice(0, 10),
              ]),
            }
          : undefined,
    });
  }
  if (included.has("attachments")) {
    sectionCounts.attachments = dbCase.evidences.length;
    sections.push({
      id: "attachments",
      title: "Attachments & References",
      sourceKind: "verified_record",
      itemCount: dbCase.evidences.length,
      summary:
        dbCase.evidences.length > 0
          ? `${dbCase.evidences.length} private storage object reference(s)${windowLabel}.`
          : `No attachments recorded${windowLabel}.`,
      table:
        dbCase.evidences.length > 0
          ? {
              columns: ["File Name", "Storage Ref", "Size (bytes)", "Uploaded"],
              rows: dbCase.evidences.map((ev) => [
                ev.fileName,
                ev.storageKey.slice(-36),
                String(ev.fileSize),
                ev.uploadedAt.toISOString().slice(0, 10),
              ]),
            }
          : undefined,
    });
  }
  if (included.has("suspect_information")) {
    sectionCounts.suspect_information = dbCase.suspects.length;
    sections.push({
      id: "suspect_information",
      title: "Suspect Information",
      sourceKind: "verified_record",
      itemCount: dbCase.suspects.length,
      summary:
        dbCase.suspects.length > 0
          ? `${dbCase.suspects.length} linked subject(s)${windowLabel}. Association records represent investigative links, not findings of guilt.`
          : `No suspects linked to ${dbCase.caseNumber}${windowLabel}.`,
      table:
        dbCase.suspects.length > 0
          ? {
              columns: ["Subject ID", "Name", "Case Status", "Role", "Confidence"],
              rows: dbCase.suspects.map((s) => [
                s.criminal.criminalId,
                `${s.criminal.firstName} ${s.criminal.lastName}`,
                s.status.replaceAll("_", " "),
                s.role.replaceAll("_", " "),
                s.matchConfidence > 0 ? `${Math.round(s.matchConfidence)}%` : "—",
              ]),
            }
          : undefined,
    });
  }
  if (included.has("witness_statements")) {
    sectionCounts.witness_statements = dbCase.witnesses.length;
    sections.push({
      id: "witness_statements",
      title: "Witness Statements",
      sourceKind: "witness_statement",
      itemCount: dbCase.witnesses.length,
      summary:
        dbCase.witnesses.length > 0
          ? "Recorded witness accounts preserve original phrasing and source uncertainty. Protected witness identities are redacted."
          : `No witness statements recorded${windowLabel}.`,
      table:
        dbCase.witnesses.length > 0
          ? {
              columns: ["Witness", "Type", "Statement Excerpt", "Interview Date"],
              rows: dbCase.witnesses.map((w) => [
                w.isProtected ? "Protected Witness" : w.name,
                w.witnessType.replaceAll("_", " "),
                (w.statement || "No statement recorded").slice(0, 160),
                w.interviewDate.toISOString().slice(0, 10),
              ]),
            }
          : undefined,
    });
  }
  if (included.has("forensic_analysis")) {
    sectionCounts.forensic_analysis = dbCase.sketches.length;
    if (dbCase.sketches.length > 0) isAiGenerated = true;
    sections.push({
      id: "forensic_analysis",
      title: "AI-Assisted Findings",
      sourceKind: "ai_analysis",
      itemCount: dbCase.sketches.length,
      summary:
        dbCase.sketches.length > 0
          ? `${dbCase.sketches.length} AI-generated composite sketch(es)${windowLabel}. Treat AI-assisted output strictly as an investigative aid requiring human verification.`
          : `No AI-generated sketches recorded${windowLabel}.`,
      table:
        dbCase.sketches.length > 0
          ? {
              columns: ["Sketch ID", "Description", "Matches", "Created"],
              rows: dbCase.sketches.map((sk) => [
                sk.id.slice(0, 8),
                sk.description || "Composite sketch",
                String(sk.recognitionResults.length),
                sk.createdAt.toISOString().slice(0, 10),
              ]),
            }
          : undefined,
    });
  }
  if (included.has("investigation_timeline")) {
    sectionCounts.investigation_timeline = uniqueLogs.length;
    sections.push({
      id: "investigation_timeline",
      title: "Investigation Timeline",
      sourceKind: "verified_record",
      itemCount: uniqueLogs.length,
      summary:
        uniqueLogs.length > 0
          ? `Chronological deduplicated audit log for ${dbCase.caseNumber}${windowLabel}.`
          : `No timeline audit events recorded${windowLabel}.`,
      table:
        uniqueLogs.length > 0
          ? {
              columns: ["Timestamp (UTC)", "Actor", "Action", "Entity"],
              rows: uniqueLogs.map((l) => [
                l.createdAt.toISOString().slice(0, 19).replace("T", " "),
                l.user?.name || "System",
                l.action,
                l.entityType,
              ]),
            }
          : undefined,
    });
  }
  if (included.has("activity_logs") && !included.has("investigation_timeline")) {
    sectionCounts.activity_logs = uniqueLogs.length;
    sections.push({
      id: "activity_logs",
      title: "Activity Logs",
      sourceKind: "verified_record",
      itemCount: uniqueLogs.length,
      summary:
        uniqueLogs.length > 0
          ? `Audit activity entries for ${dbCase.caseNumber}${windowLabel}.`
          : `No activity log entries recorded${windowLabel}.`,
      table:
        uniqueLogs.length > 0
          ? {
              columns: ["Timestamp (UTC)", "Actor", "Action", "Entity Ref"],
              rows: uniqueLogs.map((l) => [
                l.createdAt.toISOString().slice(0, 19).replace("T", " "),
                l.user?.name || "System",
                l.action,
                l.entityId ? l.entityId.slice(0, 12) : "—",
              ]),
            }
          : undefined,
    });
  }
  if (included.has("conclusion")) {
    sectionCounts.conclusion = 1;
    sections.push({
      id: "conclusion",
      title: "Conclusion",
      sourceKind: "verified_record",
      itemCount: 1,
      summary: `Case ${dbCase.caseNumber} status is recorded as "${dbCase.status.replaceAll(
        "_",
        " "
      )}". This document compiles authorized database records only and does not determine guilt, innocence, or final legal disposition.`,
    });
  }

  return {
    sections,
    sectionCounts,
    description,
    relatedCaseNumber,
    relatedRecordLabel,
    scope,
    isAiGenerated,
    sourceDataTimestamp,
    minClassification,
  };
}

export async function renderReportBytes(
  detail: ReportDetailItem,
  format: ForensicReportFormat,
  actor: SessionActor
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const filename = formatReportFilename(
    detail.reportNumber,
    detail.type,
    format,
    detail.version
  );

  if (format === "CSV") {
    return {
      buffer: buildReportCsvBuffer(detail),
      contentType: "text/csv; charset=utf-8",
      filename,
    };
  }

  if (format === "DOCX") {
    return {
      buffer: buildReportDocxBuffer(detail),
      contentType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      filename,
    };
  }

  if (detail.type === "CASE_REPORT" && detail.caseId && !detail.dateRange.from && !detail.dateRange.to) {
    try {
      const source = await getCaseReportSource(detail.caseId);
      if (source) {
        const pdfData = buildCaseReportData(
          source,
          { name: actor.name, role: actor.role },
          {
            reportId: detail.reportNumber,
            version: `${detail.version}.0`,
            classification: detail.classification.replaceAll("_", " "),
            fileHash: detail.sha256Hash || undefined,
            extraNotes: detail.notes || undefined,
          }
        );
        const pdfBuf = await renderToBuffer(
          React.createElement(CaseReportDocument, {
            data: pdfData,
          }) as React.ReactElement<Record<string, unknown>>
        );
        return {
          buffer: Buffer.from(pdfBuf),
          contentType: "application/pdf",
          filename,
        };
      }
    } catch (casePdfErr) {
      console.warn("[Reports] Using generic PDF template:", casePdfErr);
    }
  }

  const genericBuf = await renderToBuffer(
    React.createElement(ForensixGenericReportDocument, {
      data: detail,
    }) as React.ReactElement<Record<string, unknown>>
  );
  return {
    buffer: Buffer.from(genericBuf),
    contentType: "application/pdf",
    filename,
  };
}

async function resolveAnchorCaseId(input: GenerateReportInput): Promise<string> {
  if (
    (input.type === "CASE_REPORT" || input.type === "EVIDENCE_REPORT") &&
    input.relatedRecordId &&
    input.relatedRecordId !== "SYSTEM_ALL"
  ) {
    const c = await prisma.case.findFirst({
      where: {
        OR: [{ id: input.relatedRecordId }, { caseNumber: input.relatedRecordId }],
      },
      select: { id: true },
    });
    if (c) return c.id;
  }

  if (input.type === "SUSPECT_PROFILE" && input.relatedRecordId) {
    const link = await prisma.caseSuspect.findFirst({
      where: {
        OR: [
          { criminalId: input.relatedRecordId },
          { criminal: { criminalId: input.relatedRecordId } },
        ],
      },
      select: { caseId: true },
    });
    if (link) return link.caseId;
  }

  if (input.relatedRecordId && input.relatedRecordId !== "SYSTEM_ALL") {
    const maybeCase = await prisma.case.findFirst({
      where: {
        OR: [{ id: input.relatedRecordId }, { caseNumber: input.relatedRecordId }],
      },
      select: { id: true },
    });
    if (maybeCase) return maybeCase.id;
  }

  const fallbackCase = await prisma.case.findFirst({
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!fallbackCase) {
    throw new Error("At least one case record must exist before generating reports.");
  }
  return fallbackCase.id;
}

async function persistCompiledReport(params: {
  input: GenerateReportInput;
  actor: SessionActor;
  anchorCaseId: string;
  reportNumber: string;
  version: number;
  parentReportId: string | null;
  previousVersionId: string | null;
  auditAction: "REPORT_GENERATED" | "REPORT_REGENERATED";
}): Promise<ReportDetailItem> {
  const {
    input,
    actor,
    anchorCaseId,
    reportNumber,
    version,
    parentReportId,
    previousVersionId,
    auditAction,
  } = params;

  if (!canAccessClassification(actor.role, input.classification)) {
    throw new Error(
      `Your role (${actor.role}) is not authorized to assign classification "${input.classification}".`
    );
  }

  const compiled = await compileReportSections(input, anchorCaseId);

  // Enforce source minimum classification (never downgrade sensitive records)
  if (
    CLASSIFICATION_RANK[input.classification] <
    CLASSIFICATION_RANK[compiled.minClassification]
  ) {
    throw new Error(
      `Minimum permitted confidentiality level for this source record is "${compiled.minClassification.replaceAll(
        "_",
        " "
      )}".`
    );
  }

  if (input.includedSections.includes("investigator_notes") && input.notes?.trim()) {
    compiled.sectionCounts.investigator_notes = 1;
    compiled.sections.push({
      id: "investigator_notes",
      title: "Investigator Notes",
      sourceKind: "investigator_note",
      itemCount: 1,
      summary: input.notes.trim(),
    });
  }

  const reportId = crypto.randomUUID();
  const initialEnvelope: StoredReportEnvelope = {
    schemaVersion: 1,
    reportNumber,
    version,
    parentReportId,
    previousVersionId,
    sourceDataTimestamp: compiled.sourceDataTimestamp,
    idempotencyKey: input.idempotencyKey || null,
    type: input.type,
    description: compiled.description,
    status: "PROCESSING",
    format: input.format,
    classification: input.classification,
    scope: compiled.scope,
    relatedRecordId: input.relatedRecordId || null,
    relatedRecordLabel: compiled.relatedRecordLabel,
    relatedCaseNumber: compiled.relatedCaseNumber,
    storageKey: null,
    fileSize: null,
    sha256Hash: null,
    dateRange: {
      from: input.dateFrom || null,
      to: input.dateTo || null,
    },
    includedSections: input.includedSections,
    sectionCounts: compiled.sectionCounts,
    notes: input.notes || "",
    isAiGenerated: compiled.isAiGenerated,
    completedAt: null,
    exportedAt: null,
    exportCount: 0,
    archivedAt: null,
    errorMessage: null,
    sections: compiled.sections,
  };

  const downloadRoute = `/api/reports/${encodeURIComponent(reportId)}/download`;
  const created = await prisma.report.create({
    data: {
      id: reportId,
      title: input.title,
      content: JSON.stringify(initialEnvelope),
      fileUrl: downloadRoute,
      caseId: anchorCaseId,
      authorId: actor.id,
    },
    select: REPORT_SELECT,
  });

  broadcastReportEvent({
    type: "REPORT_GENERATION_STARTED",
    reportId,
    reportNumber,
    version,
    status: "PROCESSING",
    caseId: anchorCaseId,
  });

  const draftDetail = mapRowToItems(
    created,
    actor,
    new Map([[parentReportId || reportId, version]]),
    new Map(),
    new Map()
  ).detail;

  try {
    const rendered = await renderReportBytes(draftDetail, input.format, actor);
    const sha256Hash = crypto
      .createHash("sha256")
      .update(rendered.buffer)
      .digest("hex");
    const ext = input.format.toLowerCase();
    const storageKey = `reports/${anchorCaseId}/${reportId}.${ext}`;
    let persistedKey: string | null = null;

    try {
      await tigris.send(
        new PutObjectCommand({
          Bucket: TIGRIS_BUCKET,
          Key: storageKey,
          Body: rendered.buffer,
          ContentType: rendered.contentType,
          Metadata: {
            sha256: sha256Hash,
            "report-number": reportNumber,
            "report-id": reportId,
            version: String(version),
          },
        })
      );
      const head = await tigris.send(
        new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: storageKey })
      );
      if (head.ContentLength && head.ContentLength === rendered.buffer.byteLength) {
        persistedKey = storageKey;
      }
    } catch (s3Err) {
      console.warn(
        "[Reports] Private Tigris storage upload skipped (on-demand rendering active):",
        s3Err instanceof Error ? s3Err.message : s3Err
      );
    }

    const completedEnvelope: StoredReportEnvelope = {
      ...initialEnvelope,
      status: "COMPLETED",
      storageKey: persistedKey,
      fileSize: rendered.buffer.byteLength,
      sha256Hash,
      completedAt: new Date().toISOString(),
    };

    const updated = await prisma.report.update({
      where: { id: reportId },
      data: {
        content: JSON.stringify(completedEnvelope),
        fileUrl: downloadRoute,
      },
      select: REPORT_SELECT,
    });

    await recordAuditLogAction({
      caseId: anchorCaseId,
      caseNumber: created.case.caseNumber,
      action: auditAction,
      entityType: "Report",
      entityId: reportId,
      details: {
        reportNumber,
        version,
        previousVersionId,
        type: input.type,
        format: input.format,
        classification: input.classification,
        sha256Hash,
        fileSize: rendered.buffer.byteLength,
        storagePersisted: Boolean(persistedKey),
      },
    });

    revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
    revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
    broadcastReportEvent({
      type: "REPORT_COMPLETED",
      reportId,
      reportNumber,
      version,
      status: "COMPLETED",
      caseId: anchorCaseId,
    });

    return mapRowToItems(
      updated,
      actor,
      new Map([[parentReportId || reportId, version]]),
      new Map(),
      new Map()
    ).detail;
  } catch (err) {
    const failedEnv: StoredReportEnvelope = {
      ...initialEnvelope,
      status: "FAILED",
      errorMessage:
        err instanceof Error ? err.message : "Report rendering failed.",
    };
    await prisma.report
      .update({
        where: { id: reportId },
        data: { content: JSON.stringify(failedEnv), fileUrl: null },
      })
      .catch(() => {});
    broadcastReportEvent({
      type: "REPORT_FAILED",
      reportId,
      reportNumber,
      version,
      status: "FAILED",
      caseId: anchorCaseId,
    });
    throw err;
  }
}

export async function createAndPersistReport(
  input: GenerateReportInput,
  actor: SessionActor
): Promise<{ report: ReportDetailItem; deduplicated: boolean }> {
  // Idempotency guard prevents duplicate reports on double-click or network retry
  if (input.idempotencyKey && input.idempotencyKey.trim().length >= 8) {
    const key = input.idempotencyKey.trim();
    const recentSince = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentRows = await prisma.report.findMany({
      where: {
        authorId: actor.id,
        createdAt: { gte: recentSince },
      },
      orderBy: { createdAt: "desc" },
      select: REPORT_SELECT,
      take: 30,
    });
    for (const r of recentRows) {
      const env = parseReportEnvelope(r.content, {
        id: r.id,
        title: r.title,
        caseNumber: r.case.caseNumber,
        createdAt: r.createdAt,
        fileUrl: r.fileUrl,
      });
      if (env.idempotencyKey === key) {
        return {
          report: mapRowToItems(
            r,
            actor,
            new Map([[toLineageKey(r.id, env), env.version]]),
            new Map(),
            new Map()
          ).detail,
          deduplicated: true,
        };
      }
    }
  }

  const anchorCaseId = await resolveAnchorCaseId(input);
  const reportNumber = await generateNextReportNumber();
  const report = await persistCompiledReport({
    input,
    actor,
    anchorCaseId,
    reportNumber,
    version: 1,
    parentReportId: null,
    previousVersionId: null,
    auditAction: "REPORT_GENERATED",
  });

  broadcastReportEvent({
    type: "REPORT_CREATED",
    reportId: report.id,
    reportNumber: report.reportNumber,
    version: report.version,
    status: report.status,
    caseId: anchorCaseId,
  });

  return { report, deduplicated: false };
}

export async function archiveOrRestoreReport(
  reportId: string,
  action: "archive" | "restore" | "regenerate",
  actor: SessionActor
): Promise<{ status: number; error?: string; report?: ReportDetailItem }> {
  const row = await prisma.report.findUnique({
    where: { id: reportId },
    select: REPORT_SELECT,
  });
  if (!row) return { status: 404, error: "Report not found." };

  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });
  if (!canAccessClassification(actor.role, env.classification)) {
    return { status: 403, error: "Forbidden: Insufficient clearance for this report." };
  }
  if (actor.role.toUpperCase() !== "ADMIN" && row.authorId !== actor.id) {
    return {
      status: 403,
      error: "Forbidden: Only the report author or an administrator may modify this report.",
    };
  }

  // Immutable versioning: regenerating creates a NEW version row and preserves historical snapshots
  if (action === "regenerate") {
    const rootId = toLineageKey(row.id, env);
    const siblings = await prisma.report.findMany({
      where: { caseId: row.caseId },
      select: { id: true, title: true, content: true, createdAt: true, fileUrl: true },
      take: 100,
    });
    let maxVersion = env.version;
    for (const s of siblings) {
      const sEnv = parseReportEnvelope(s.content, {
        id: s.id,
        title: s.title,
        caseNumber: row.case.caseNumber,
        createdAt: s.createdAt,
        fileUrl: s.fileUrl,
      });
      if (toLineageKey(s.id, sEnv) === rootId && sEnv.version > maxVersion) {
        maxVersion = sEnv.version;
      }
    }

    const nextReport = await persistCompiledReport({
      input: {
        title: row.title,
        type: env.type,
        relatedRecordId: env.relatedRecordId,
        dateFrom: env.dateRange.from,
        dateTo: env.dateRange.to,
        includedSections:
          env.includedSections.length > 0 ? env.includedSections : ["executive_summary"],
        format: env.format,
        classification: env.classification,
        notes: env.notes,
        idempotencyKey: null,
      },
      actor,
      anchorCaseId: row.caseId,
      reportNumber: env.reportNumber,
      version: maxVersion + 1,
      parentReportId: rootId,
      previousVersionId: row.id,
      auditAction: "REPORT_REGENERATED",
    });

    return { status: 200, report: nextReport };
  }

  const nextEnv: StoredReportEnvelope =
    action === "archive"
      ? { ...env, status: "ARCHIVED", archivedAt: new Date().toISOString() }
      : { ...env, status: "COMPLETED", archivedAt: null };

  const updated = await prisma.report.update({
    where: { id: row.id },
    data: {
      content: JSON.stringify(nextEnv),
      fileUrl: `/api/reports/${encodeURIComponent(row.id)}/download`,
    },
    select: REPORT_SELECT,
  });

  await recordAuditLogAction({
    caseId: row.caseId,
    caseNumber: row.case.caseNumber,
    action: action === "archive" ? "REPORT_ARCHIVED" : "REPORT_RESTORED",
    entityType: "Report",
    entityId: row.id,
    details: { reportNumber: nextEnv.reportNumber, version: nextEnv.version },
  });

  revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
  broadcastReportEvent({
    type: action === "archive" ? "REPORT_ARCHIVED" : "REPORT_RESTORED",
    reportId: row.id,
    reportNumber: nextEnv.reportNumber,
    version: nextEnv.version,
    status: nextEnv.status,
    caseId: row.caseId,
  });

  return {
    status: 200,
    report: mapRowToItems(
      updated,
      actor,
      new Map([[toLineageKey(updated.id, nextEnv), nextEnv.version]]),
      new Map(),
      new Map()
    ).detail,
  };
}

export async function updateReportMetadata(
  reportId: string,
  updates: { title?: string; notes?: string; classification?: ForensicReportClassification },
  actor: SessionActor
): Promise<{ status: number; error?: string; report?: ReportDetailItem }> {
  const row = await prisma.report.findUnique({
    where: { id: reportId },
    select: REPORT_SELECT,
  });
  if (!row) return { status: 404, error: "Report not found." };

  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });
  if (!canAccessClassification(actor.role, env.classification)) {
    return { status: 403, error: "Forbidden: Insufficient clearance." };
  }
  if (actor.role.toUpperCase() !== "ADMIN" && row.authorId !== actor.id) {
    return { status: 403, error: "Forbidden: Only the author or an administrator may edit this report." };
  }
  if (updates.classification && !canAccessClassification(actor.role, updates.classification)) {
    return { status: 403, error: "Forbidden: Role cannot assign this classification level." };
  }

  const nextEnv: StoredReportEnvelope = {
    ...env,
    notes: updates.notes !== undefined ? updates.notes.trim() : env.notes,
    classification: updates.classification ?? env.classification,
  };

  const updated = await prisma.report.update({
    where: { id: row.id },
    data: {
      title: updates.title?.trim() || row.title,
      content: JSON.stringify(nextEnv),
    },
    select: REPORT_SELECT,
  });

  await recordAuditLogAction({
    caseId: row.caseId,
    caseNumber: row.case.caseNumber,
    action: "REPORT_UPDATED",
    entityType: "Report",
    entityId: row.id,
    details: { reportNumber: nextEnv.reportNumber, version: nextEnv.version },
  });

  revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
  broadcastReportEvent({
    type: "REPORT_UPDATED",
    reportId: row.id,
    reportNumber: nextEnv.reportNumber,
    version: nextEnv.version,
    status: nextEnv.status,
    caseId: row.caseId,
  });

  return {
    status: 200,
    report: mapRowToItems(
      updated,
      actor,
      new Map([[toLineageKey(updated.id, nextEnv), nextEnv.version]]),
      new Map(),
      new Map()
    ).detail,
  };
}

export async function deleteReportOnly(
  reportId: string,
  actor: SessionActor
): Promise<{ status: number; error?: string }> {
  const row = await prisma.report.findUnique({
    where: { id: reportId },
    select: {
      id: true,
      title: true,
      content: true,
      fileUrl: true,
      caseId: true,
      authorId: true,
      createdAt: true,
      case: { select: { caseNumber: true } },
    },
  });
  if (!row) return { status: 404, error: "Report not found." };

  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });
  if (!canAccessClassification(actor.role, env.classification)) {
    return { status: 403, error: "Forbidden: Insufficient clearance." };
  }
  if (actor.role.toUpperCase() !== "ADMIN" && row.authorId !== actor.id) {
    return {
      status: 403,
      error: "Forbidden: Only the report author or an administrator may delete this report.",
    };
  }

  if (env.storageKey) {
    try {
      await tigris.send(
        new DeleteObjectCommand({ Bucket: TIGRIS_BUCKET, Key: env.storageKey })
      );
    } catch {
      // Ignore missing blob during report cleanup
    }
  }

  await prisma.report.delete({ where: { id: row.id } });

  await recordAuditLogAction({
    caseId: row.caseId,
    caseNumber: row.case.caseNumber,
    action: "REPORT_DELETED",
    entityType: "Report",
    entityId: row.id,
    details: { reportNumber: env.reportNumber, version: env.version, title: row.title },
  });

  revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
  revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
  broadcastReportEvent({
    type: "REPORT_DELETED",
    reportId: row.id,
    reportNumber: env.reportNumber,
    version: env.version,
    caseId: row.caseId,
  });

  return { status: 200 };
}

export async function downloadReportPayload(
  reportId: string,
  actor: SessionActor,
  requestedFormat?: ForensicReportFormat
): Promise<
  | { status: number; error: string }
  | { status: 200; buffer: Buffer; contentType: string; filename: string }
> {
  const row = await prisma.report.findUnique({
    where: { id: reportId },
    select: REPORT_SELECT,
  });
  if (!row) return { status: 404, error: "Report not found." };

  const env = parseReportEnvelope(row.content, {
    id: row.id,
    title: row.title,
    caseNumber: row.case.caseNumber,
    createdAt: row.createdAt,
    fileUrl: row.fileUrl,
  });

  if (!canAccessClassification(actor.role, env.classification)) {
    return {
      status: 403,
      error: "Forbidden: Your clearance does not allow downloading this report.",
    };
  }

  if (env.status === "PROCESSING" || env.status === "PENDING") {
    return {
      status: 409,
      error: "Report is still processing and not yet available for download.",
    };
  }
  if (env.status === "FAILED") {
    return {
      status: 409,
      error: "Report generation failed. Regenerate a new version before downloading.",
    };
  }

  const parsed = mapRowToItems(
    row,
    actor,
    new Map([[toLineageKey(row.id, env), env.version]]),
    new Map(),
    new Map()
  );

  const format = requestedFormat || env.format;
  const filename = formatReportFilename(
    env.reportNumber,
    env.type,
    format,
    env.version
  );

  let payload: { buffer: Buffer; contentType: string; filename: string } | null = null;

  if (env.storageKey && format === env.format) {
    try {
      const obj = await tigris.send(
        new GetObjectCommand({ Bucket: TIGRIS_BUCKET, Key: env.storageKey })
      );
      if (obj.Body) {
        const bytes = await obj.Body.transformToByteArray();
        if (bytes.byteLength > 0) {
          payload = {
            buffer: Buffer.from(bytes),
            contentType:
              format === "PDF"
                ? "application/pdf"
                : format === "DOCX"
                ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                : "text/csv; charset=utf-8",
            filename,
          };
        }
      }
    } catch {
      payload = null;
    }
  }

  if (!payload) {
    payload = await renderReportBytes(parsed.detail, format, actor);
  }

  try {
    const nextEnv: StoredReportEnvelope = {
      ...env,
      exportCount: (env.exportCount || 0) + 1,
      exportedAt: new Date().toISOString(),
    };
    await prisma.report.update({
      where: { id: row.id },
      data: { content: JSON.stringify(nextEnv) },
    });
    await recordAuditLogAction({
      caseId: row.caseId,
      caseNumber: row.case.caseNumber,
      action: "REPORT_EXPORTED",
      entityType: "Report",
      entityId: row.id,
      details: {
        reportNumber: env.reportNumber,
        version: env.version,
        format,
        type: REPORT_TYPE_LABEL[env.type],
      },
    });
    revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
    broadcastReportEvent({
      type: "REPORT_EXPORTED",
      reportId: row.id,
      reportNumber: env.reportNumber,
      version: env.version,
      caseId: row.caseId,
    });
  } catch {
    // Do not block download on non-fatal audit failure
  }

  return { status: 200, ...payload };
}
