import { unstable_cache } from "next/cache";
import { prisma, withDbRetry } from "@/lib/prisma";
import { getServerSession } from "@/lib/session";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { CaseStatus, CasePriority, Prisma } from "@prisma/client";

export interface CaseMetrics {
  total: number;
  open: number;
  underInvestigation: number;
  resolved: number;
}

interface RawCaseMetricsRow {
  total: number;
  open_cnt: number;
  investigating_cnt: number;
  resolved_cnt: number;
}

/**
 * Single-pass conditional aggregate for case metrics (replaces 4 separate COUNT(*) queries).
 * Cached for 30s and invalidated immediately on case mutations.
 */
const fetchCaseMetricsCached = unstable_cache(
  async (): Promise<CaseMetrics> => {
    try {
      const rows = await withDbRetry(() =>
        prisma.$queryRaw<RawCaseMetricsRow[]>`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE "status" = 'OPEN')::int AS open_cnt,
            COUNT(*) FILTER (WHERE "status" = 'UNDER_INVESTIGATION')::int AS investigating_cnt,
            COUNT(*) FILTER (WHERE "status" IN ('CLOSED', 'ARCHIVED'))::int AS resolved_cnt
          FROM "Case"
        `
      );
      const r = rows[0];
      return {
        total: r?.total ?? 0,
        open: r?.open_cnt ?? 0,
        underInvestigation: r?.investigating_cnt ?? 0,
        resolved: r?.resolved_cnt ?? 0,
      };
    } catch (error) {
      console.error("Failed to query case metrics from database:", error);
      return { total: 0, open: 0, underInvestigation: 0, resolved: 0 };
    }
  },
  ["case-metrics-v1"],
  {
    revalidate: 30,
    tags: [CACHE_TAGS.CASES, CACHE_TAGS.DASHBOARD],
  }
);

export async function getCaseMetrics(): Promise<CaseMetrics> {
  return fetchCaseMetricsCached();
}

export async function getCases(filters?: { status?: CaseStatus; priority?: CasePriority; search?: string }) {
  await getServerSession();

  const whereClause: Prisma.CaseWhereInput = {};

  if (filters?.status) {
    whereClause.status = filters.status;
  }

  if (filters?.priority) {
    whereClause.priority = filters.priority;
  }

  if (filters?.search) {
    whereClause.OR = [
      { title: { contains: filters.search, mode: "insensitive" } },
      { caseNumber: { contains: filters.search, mode: "insensitive" } },
    ];
  }

  return await withDbRetry(async () => {
    return await prisma.case.findMany({
      where: whereClause,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        caseNumber: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        assignedToId: true,
        createdAt: true,
        updatedAt: true,
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  });
}

export async function getCaseById(caseId: string) {
  await getServerSession();

  const caseData = await withDbRetry(async () => {
    return await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        evidences: {
          orderBy: { uploadedAt: "desc" },
        },
      },
    });
  });

  if (!caseData) {
    throw new Error("Case not found");
  }

  return caseData;
}

export async function getCaseSuspects(caseNumberOrId: string) {
  try {
    return await withDbRetry(async () => {
      return await prisma.caseSuspect.findMany({
        where: {
          case: {
            OR: [
              { id: caseNumberOrId },
              { caseNumber: { equals: caseNumberOrId, mode: "insensitive" } },
            ],
          },
        },
        include: {
          criminal: {
            select: {
              id: true,
              criminalId: true,
              firstName: true,
              lastName: true,
              alias: true,
              status: true,
              riskLevel: true,
              mugshotUrl: true,
              dateOfBirth: true,
              gender: true,
              nationality: true,
              address: true,
              lastKnownLocation: true,
              demographics: true,
              description: true,
            },
          },
          assignedOfficer: {
            select: {
              id: true,
              name: true,
              badgeId: true,
              role: true,
            },
          },
        },
        orderBy: { addedAt: "desc" },
      });
    });
  } catch (error) {
    console.warn("Failed to query case suspects:", error);
    return [];
  }
}
