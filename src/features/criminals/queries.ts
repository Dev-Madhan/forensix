import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma, withDbRetry } from "@/lib/prisma";
import { getServerSession } from "@/lib/session";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { CriminalRiskLevel, CriminalStatus, Prisma } from "@prisma/client";
import { type CriminalItem } from "@/features/criminals/types";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { formatCriminalDob, computeCriminalAge } from "@/features/criminals/formatters";
import { extractCriminalIdFromSlug } from "@/features/criminals/slug";

export interface GetCriminalsFilters {
  status?: CriminalStatus | string;
  riskLevel?: CriminalRiskLevel | string;
  search?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  take?: number;
  skip?: number;
  sortKey?: "name" | "id" | "dob" | "risk" | "status";
  sortOrder?: "asc" | "desc";
}

export interface PaginatedCriminalsResult {
  items: CriminalItem[];
  totalCount: number;
  pageCount: number;
  currentPage: number;
  pageSize: number;
}

/**
 * Lightweight listing query for the Criminal Database table.
 * - Uses request-memoized session check (zero duplicate DB auth queries).
 * - Drops the previously unused deep caseLinks->case join (uses _count.caseLinks only).
 * - Explicitly selects only listing-required columns (excludes description, dnaProfileCode, fingerprintScanUrl, etc.).
 */
export async function getCriminals(filters?: GetCriminalsFilters) {
  await getServerSession();

  const whereClause: Prisma.CriminalWhereInput = {};

  if (filters?.status && filters.status !== "ALL") {
    const raw = String(filters.status).trim().toUpperCase();
    if (raw === "INACTIVE" || raw === "ARCHIVED") {
      whereClause.status = { in: [CriminalStatus.INACTIVE, CriminalStatus.ARCHIVED] };
    } else if (Object.values(CriminalStatus).includes(raw as CriminalStatus)) {
      whereClause.status = raw as CriminalStatus;
    }
  }

  if (filters?.riskLevel && filters.riskLevel !== "ALL") {
    const raw = String(filters.riskLevel).trim().toUpperCase();
    if (raw === "HIGH") {
      whereClause.riskLevel = { in: [CriminalRiskLevel.HIGH, CriminalRiskLevel.CRITICAL] };
    } else if (Object.values(CriminalRiskLevel).includes(raw as CriminalRiskLevel)) {
      whereClause.riskLevel = raw as CriminalRiskLevel;
    }
  }

  if (filters?.category && filters.category !== "ALL" && filters.category.trim()) {
    const cat = filters.category.trim();
    whereClause.AND = [
      {
        OR: [
          { demographics: { path: ["primaryCategory"], string_contains: cat } },
          { demographics: { path: ["category"], string_contains: cat } },
          { demographics: { path: ["secondaryCategory"], string_contains: cat } },
        ],
      },
    ];
  }

  if (filters?.search && filters.search.trim()) {
    const s = filters.search.trim();
    whereClause.OR = [
      { firstName: { contains: s, mode: "insensitive" } },
      { lastName: { contains: s, mode: "insensitive" } },
      { alias: { contains: s, mode: "insensitive" } },
      { criminalId: { contains: s, mode: "insensitive" } },
      { lastKnownLocation: { contains: s, mode: "insensitive" } },
    ];
  }

  let orderByClause: Prisma.CriminalOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "asc" }];
  if (filters?.sortKey) {
    const dir = filters.sortOrder === "asc" ? "asc" : "desc";
    if (filters.sortKey === "name") {
      orderByClause = [{ lastName: dir }, { firstName: dir }, { id: "asc" }];
    } else if (filters.sortKey === "id") {
      orderByClause = [{ criminalId: dir }, { id: "asc" }];
    } else if (filters.sortKey === "dob") {
      orderByClause = [{ dateOfBirth: dir }, { id: "asc" }];
    } else if (filters.sortKey === "risk") {
      orderByClause = [{ riskLevel: dir }, { id: "asc" }];
    } else if (filters.sortKey === "status") {
      orderByClause = [{ status: dir }, { id: "asc" }];
    }
  }

  const page = Math.max(1, filters?.page || 1);
  const pageSize = Math.min(100, Math.max(1, filters?.pageSize || filters?.take || 10));
  const skip =
    filters?.skip !== undefined
      ? filters.skip
      : (page - 1) * pageSize;
  const take = pageSize;

  const { criminals, totalCount } = await withDbRetry(async () => {
    const [cList, count] = await Promise.all([
      prisma.criminal.findMany({
        where: whereClause,
        select: {
          id: true,
          criminalId: true,
          firstName: true,
          lastName: true,
          alias: true,
          dateOfBirth: true,
          gender: true,
          nationality: true,
          address: true,
          status: true,
          riskLevel: true,
          mugshotUrl: true,
          demographics: true,
          lastKnownLocation: true,
          _count: {
            select: {
              caseLinks: true,
            },
          },
        },
        orderBy: orderByClause,
        skip,
        take,
      }),
      prisma.criminal.count({ where: whereClause }),
    ]);
    return { criminals: cList, totalCount: count };
  });

  return { criminals, totalCount, page, pageSize };
}

/**
 * Returns formatted CriminalItem objects ready for the CriminalsTable component
 * with pagination metadata attached for backwards compatibility.
 */
export async function getCriminalsForTable(
  filters?: GetCriminalsFilters
): Promise<CriminalItem[] & { totalCount: number; pageCount: number; currentPage: number; pageSize: number }> {
  try {
    const { criminals: dbCriminals, totalCount, page, pageSize } = await getCriminals(filters);

    if (dbCriminals.length === 0) {
      const empty = [] as unknown as CriminalItem[] & {
        totalCount: number;
        pageCount: number;
        currentPage: number;
        pageSize: number;
      };
      empty.totalCount = totalCount;
      empty.pageCount = Math.max(1, Math.ceil(totalCount / (pageSize || 1)));
      empty.currentPage = page;
      empty.pageSize = pageSize;
      return empty;
    }

    const statusMap: Record<string, "Active" | "Inactive" | "Wanted" | "In Custody" | "Under Surveillance"> = {
      ACTIVE: "Active",
      WANTED: "Wanted",
      INACTIVE: "Inactive",
      ARCHIVED: "Inactive",
    };

    const riskMap: Record<string, "High" | "Medium" | "Low"> = {
      CRITICAL: "High",
      HIGH: "High",
      MEDIUM: "Medium",
      LOW: "Low",
    };

    const formatted = dbCriminals.map((c) => {
      const demo = (c.demographics as Record<string, unknown>) || {};
      const age = computeCriminalAge(c.dateOfBirth, typeof demo.age === "number" ? demo.age : undefined);
      const formattedDob = formatCriminalDob(c.dateOfBirth);

      const primaryCat = String(demo.primaryCategory || demo.category || "General Offense");
      const secondaryCat = demo.secondaryCategory || demo.secondaryCategories;
      const secondaryList = Array.isArray(secondaryCat)
        ? secondaryCat.map(String)
        : typeof secondaryCat === "string" && secondaryCat.trim()
        ? secondaryCat.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [];
      const crimeCategories = Array.from(new Set([primaryCat, ...secondaryList].filter(Boolean)));
      if (crimeCategories.length === 0) {
        crimeCategories.push("General Offense");
      }

      const rawAliases = [
        ...(Array.isArray(demo.aliases) ? demo.aliases.map(String) : demo.aliases ? [String(demo.aliases)] : []),
        ...(demo.knownAs ? [String(demo.knownAs)] : []),
        ...(c.alias ? [c.alias] : []),
      ].filter(Boolean);
      const aliases = Array.from(new Set(rawAliases));
      const primaryAlias = c.alias || (demo.knownAs ? String(demo.knownAs) : "") || (aliases.length > 0 ? aliases[0] : "—");

      // Request lightweight 256px WebP derivative for listing thumbnails (original untouched)
      const resolvedMugshot =
        getSafeStorageUrl(c.mugshotUrl, "/images/suspects/arun-prakash.jpg", { width: 256 }) ||
        "/images/suspects/arun-prakash.jpg";

      const resolvedLocation =
        c.lastKnownLocation ||
        c.address ||
        (demo.knownAddresses ? String(demo.knownAddresses) : "") ||
        (demo.placeOfBirth ? String(demo.placeOfBirth) : "") ||
        "Location Not Disclosed";

      return {
        id: c.id,
        criminalId: c.criminalId,
        firstName: c.firstName,
        lastName: c.lastName,
        alias: primaryAlias,
        aliases: aliases.length > 0 ? aliases : primaryAlias !== "—" ? [primaryAlias] : [],
        gender: c.gender || (demo.gender ? String(demo.gender) : "Male"),
        nationality: c.nationality || (demo.nationality ? String(demo.nationality) : "Indian"),
        riskLevel: riskMap[c.riskLevel] || "Medium",
        status: statusMap[c.status] || "Active",
        lastKnownLocation: resolvedLocation,
        mugshotUrl: resolvedMugshot,
        height: String(demo.height || "—"),
        weight: String(demo.weight || "—"),
        build: String(demo.build || "—"),
        complexion: String(demo.complexion || "—"),
        eyeColor: String(demo.eyeColor || "—"),
        hairColor: String(demo.hairColor || "—"),
        distinctiveMarks: String(demo.distinctiveMarks || demo.tattoos || "None documented"),
        dateOfBirth: formattedDob,
        age,
        crimeCategories,
        linkedCases: c._count.caseLinks || Number(demo.totalCasesCount || 0),
      };
    }) as CriminalItem[] & {
      totalCount: number;
      pageCount: number;
      currentPage: number;
      pageSize: number;
    };

    formatted.totalCount = totalCount;
    formatted.pageCount = Math.max(1, Math.ceil(totalCount / (pageSize || 1)));
    formatted.currentPage = page;
    formatted.pageSize = pageSize;

    return formatted;
  } catch (error) {
    console.warn("Failed to load table criminals from database:", error);
    const fallback = [] as unknown as CriminalItem[] & {
      totalCount: number;
      pageCount: number;
      currentPage: number;
      pageSize: number;
    };
    fallback.totalCount = 0;
    fallback.pageCount = 1;
    fallback.currentPage = 1;
    fallback.pageSize = 25;
    return fallback;
  }
}

const criminalDeepInclude = {
  caseLinks: {
    include: {
      case: {
        select: {
          id: true,
          caseNumber: true,
          title: true,
          status: true,
          priority: true,
          createdAt: true,
          suspects: {
            select: {
              id: true,
              role: true,
              status: true,
              criminal: {
                select: {
                  id: true,
                  criminalId: true,
                  firstName: true,
                  lastName: true,
                  alias: true,
                  mugshotUrl: true,
                  status: true,
                  riskLevel: true,
                },
              },
            },
          },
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
    orderBy: { addedAt: "desc" as const },
  },
  evidences: {
    orderBy: { uploadedAt: "desc" as const },
  },
  recognitionResults: {
    include: {
      sketch: {
        select: {
          id: true,
          imageUrl: true,
          description: true,
          createdAt: true,
          case: {
            select: {
              id: true,
              caseNumber: true,
              title: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" as const },
  },
  records: {
    orderBy: { incidentDate: "desc" as const },
    include: {
      recordedBy: {
        select: { id: true, name: true, badgeId: true },
      },
    },
  },
  surveillanceHits: {
    orderBy: { createdAt: "desc" as const },
  },
};

/**
 * Request-memoized resolver so generateMetadata() and CriminalProfilePage()
 * execute a single deep graph query instead of duplicating it.
 */
export const resolveCriminalBySlug = cache(async function resolveCriminalBySlug(slugOrId: string) {
  await getServerSession();

  const decoded = decodeURIComponent(slugOrId).trim();

  return await withDbRetry(async () => {
    // 1. Direct UUID lookup
    let criminalData = await prisma.criminal
      .findUnique({
        where: { id: decoded },
        include: criminalDeepInclude,
      })
      .catch(() => null);

    // 2. Exact criminalId lookup (case-insensitive)
    if (!criminalData) {
      criminalData = await prisma.criminal
        .findFirst({
          where: { criminalId: { equals: decoded, mode: "insensitive" } },
          include: criminalDeepInclude,
        })
        .catch(() => null);
    }

    // 3. Extracted token from canonical slug
    if (!criminalData) {
      const extractedToken = extractCriminalIdFromSlug(decoded);
      if (extractedToken && extractedToken !== decoded) {
        criminalData = await prisma.criminal
          .findFirst({
            where: {
              OR: [
                { id: extractedToken },
                { criminalId: { equals: extractedToken, mode: "insensitive" } },
              ],
            },
            include: criminalDeepInclude,
          })
          .catch(() => null);
      }
    }

    // 4. Slugified name fallback
    if (!criminalData) {
      const nameOnly = decoded.replace(/-?(CR-\d{4}-\d+|c[a-z0-9]+|[a-f0-9-]{36})$/i, "").trim();
      const parts = nameOnly.split("-").filter(Boolean);
      if (parts.length >= 1) {
        criminalData = await prisma.criminal
          .findFirst({
            where: {
              OR: [
                {
                  AND: [
                    { firstName: { contains: parts[0], mode: "insensitive" } },
                    parts.length > 1
                      ? { lastName: { contains: parts[parts.length - 1], mode: "insensitive" } }
                      : {},
                  ],
                },
                { alias: { contains: nameOnly.replace(/-/g, " "), mode: "insensitive" } },
              ],
            },
            include: criminalDeepInclude,
          })
          .catch(() => null);
      }
    }

    if (!criminalData) {
      throw new Error("Criminal not found");
    }

    return criminalData;
  });
});

export async function getCriminalById(id: string) {
  return resolveCriminalBySlug(id);
}

interface RawCriminalMetricsRow {
  total: number;
  active_cnt: number;
  wanted_cnt: number;
  critical_cnt: number;
  confirmed_ai: number;
}

/**
 * Single-pass conditional SQL aggregate replacing 5 separate COUNT(*) round-trips.
 * Cached for 30s and invalidated immediately on criminal mutations.
 */
const fetchCriminalMetricsCached = unstable_cache(
  async () => {
    try {
      const rows = await withDbRetry(() =>
        prisma.$queryRaw<RawCriminalMetricsRow[]>`
          SELECT
            (SELECT COUNT(*)::int FROM "Criminal") AS total,
            (SELECT COUNT(*)::int FROM "Criminal" WHERE "status" = 'ACTIVE') AS active_cnt,
            (SELECT COUNT(*)::int FROM "Criminal" WHERE "status" = 'WANTED') AS wanted_cnt,
            (SELECT COUNT(*)::int FROM "Criminal" WHERE "riskLevel" = 'CRITICAL') AS critical_cnt,
            (SELECT COUNT(*)::int FROM "RecognitionResult" WHERE "status" = 'CONFIRMED') AS confirmed_ai
        `
      );
      const r = rows[0];
      const total = r?.total ?? 0;
      const active = r?.active_cnt ?? 0;
      const wanted = r?.wanted_cnt ?? 0;
      const critical = r?.critical_cnt ?? 0;
      const confirmedAiMatches = r?.confirmed_ai ?? 0;

      return {
        totalRecords: total,
        identifiedViaAI: confirmedAiMatches,
        activeWatchlist: active + wanted,
        highRiskSubjects: critical > 0 ? critical : wanted,
      };
    } catch (error) {
      console.warn("Failed to query criminal metrics (using safe fallbacks):", error);
      return {
        totalRecords: 0,
        identifiedViaAI: 0,
        activeWatchlist: 0,
        highRiskSubjects: 0,
      };
    }
  },
  ["criminal-metrics-v1"],
  {
    revalidate: 30,
    tags: [CACHE_TAGS.CRIMINALS, CACHE_TAGS.DASHBOARD],
  }
);

export async function getCriminalIntelligenceMetrics() {
  return fetchCriminalMetricsCached();
}
