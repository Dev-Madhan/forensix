import { prisma, withDbRetry } from "@/lib/prisma";
import { resolveCaseBySlug } from "@/features/cases/resolve-case";

export interface CaseReportRawSource {
  dbCase: {
    id: string;
    caseNumber: string;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    createdAt: Date;
    updatedAt: Date;
    assignedTo: {
      id: string;
      name: string;
      email: string;
      role: string;
    };
    witnesses: Array<{
      id: string;
      name: string;
      contactInfo: string | null;
      statement: string | null;
      witnessType: string;
      credibility: string;
      isProtected: boolean;
      interviewDate: Date;
      createdAt: Date;
      sketches: Array<{ id: string }>;
    }>;
    sketches: Array<{
      id: string;
      imageUrl: string;
      description: string | null;
      createdAt: Date;
      witness: { name: string } | null;
      recognitionResults: Array<{
        id: string;
        matchScore: number;
        status: string;
        createdAt: Date;
        criminal: {
          id: string;
          criminalId: string;
          firstName: string;
          lastName: string;
          alias: string | null;
        };
      }>;
    }>;
    evidences: Array<{
      id: string;
      title: string | null;
      description: string | null;
      category: string | null;
      source: string | null;
      status: string | null;
      locationFound: string | null;
      fileName: string;
      mimeType: string;
      fileSize: number;
      sha256Hash: string;
      storageKey: string;
      uploadedBy: string;
      uploadedAt: Date;
    }>;
    suspects: Array<{
      id: string;
      status: string;
      role: string;
      matchConfidence: number;
      notes: string | null;
      addedAt: Date;
      criminal: {
        id: string;
        criminalId: string;
        firstName: string;
        lastName: string;
        alias: string | null;
        riskLevel: string;
        status: string;
        lastKnownLocation: string | null;
      };
    }>;
    reports: Array<{
      id: string;
      title: string;
      createdAt: Date;
      author: { name: string; role: string };
    }>;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    details: unknown;
    createdAt: Date;
    user: { name: string; role: string } | null;
  }>;
  resolvedDetail: Awaited<ReturnType<typeof resolveCaseBySlug>> | null;
}

/**
 * Retrieves strictly authorized, real database records required to compile a case report.
 * Zero mock fallbacks: missing child relations remain empty arrays.
 */
export async function getCaseReportSource(
  caseIdentifier: string
): Promise<CaseReportRawSource | null> {
  const decodedId = decodeURIComponent(caseIdentifier).trim();
  if (!decodedId) return null;

  const dbCase = await withDbRetry(() =>
    prisma.case.findFirst({
      where: {
        OR: [
          { id: decodedId },
          { caseNumber: { equals: decodedId, mode: "insensitive" } },
        ],
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, role: true },
        },
        witnesses: {
          orderBy: { interviewDate: "desc" },
          select: {
            id: true,
            name: true,
            contactInfo: true,
            statement: true,
            witnessType: true,
            credibility: true,
            isProtected: true,
            interviewDate: true,
            createdAt: true,
            sketches: { select: { id: true } },
          },
          take: 100,
        },
        sketches: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            imageUrl: true,
            description: true,
            createdAt: true,
            witness: { select: { name: true } },
            recognitionResults: {
              orderBy: { matchScore: "desc" },
              select: {
                id: true,
                matchScore: true,
                status: true,
                createdAt: true,
                criminal: {
                  select: {
                    id: true,
                    criminalId: true,
                    firstName: true,
                    lastName: true,
                    alias: true,
                  },
                },
              },
              take: 20,
            },
          },
          take: 50,
        },
        evidences: {
          orderBy: { uploadedAt: "desc" },
          select: {
            id: true,
            title: true,
            description: true,
            category: true,
            source: true,
            status: true,
            locationFound: true,
            fileName: true,
            mimeType: true,
            fileSize: true,
            sha256Hash: true,
            storageKey: true,
            uploadedBy: true,
            uploadedAt: true,
          },
          take: 200,
        },
        suspects: {
          orderBy: { addedAt: "desc" },
          select: {
            id: true,
            status: true,
            role: true,
            matchConfidence: true,
            notes: true,
            addedAt: true,
            criminal: {
              select: {
                id: true,
                criminalId: true,
                firstName: true,
                lastName: true,
                alias: true,
                riskLevel: true,
                status: true,
                lastKnownLocation: true,
              },
            },
          },
          take: 100,
        },
        reports: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            title: true,
            createdAt: true,
            author: { select: { name: true, role: true } },
          },
          take: 50,
        },
      },
    })
  );

  if (!dbCase) {
    return null;
  }

  const evidenceIds = dbCase.evidences.map((e) => e.id);
  const auditLogs = await withDbRetry(() =>
    prisma.auditLog.findMany({
      where: {
        OR: [
          { entityId: dbCase.id },
          { entityId: dbCase.caseNumber },
          ...(evidenceIds.length > 0 ? [{ entityId: { in: evidenceIds } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        details: true,
        createdAt: true,
        user: { select: { name: true, role: true } },
      },
      take: 100,
    })
  );

  let resolvedDetail: Awaited<ReturnType<typeof resolveCaseBySlug>> | null = null;
  try {
    resolvedDetail = await resolveCaseBySlug(dbCase.id);
  } catch {
    resolvedDetail = null;
  }

  return {
    dbCase,
    auditLogs,
    resolvedDetail,
  };
}
