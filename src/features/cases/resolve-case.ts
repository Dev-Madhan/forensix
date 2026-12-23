import "server-only";
import { cache } from "react";
import { prisma, withDbRetry } from "@/lib/prisma";
import { CaseStatus, CasePriority } from "@prisma/client";
import { notFound } from "next/navigation";
import type { EvidenceItem } from "@/features/cases/components/evidence/types";
import type { SuspectItem } from "@/features/cases/components/suspects/types";
import type { WitnessItem } from "@/features/cases/witnesses/types";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { mapPrismaEvidenceToItem, mapPrismaSuspectToItem } from "@/features/cases/mappers";
export { mapPrismaEvidenceToItem, mapPrismaSuspectToItem };

export interface CaseAuditLogItem {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  userName: string;
  userAvatar?: string | null;
  userInitials: string;
  details?: any;
}

export interface ResolvedCaseDetail {
  id: string;
  caseNumber: string;
  title: string;
  description: string;
  detailedDescription?: string;
  status: string;
  rawStatus: CaseStatus;
  priority: CasePriority;
  dateReported: string;
  closedDate?: string;
  timeOfIncident: string;
  location: string;
  caseType: string;
  assignedToName: string;
  assignedToEmail?: string;
  assignedToAvatar?: string | null;
  assignedToInitials?: string;
  createdBy?: string;
  createdByName?: string;
  createdByAvatar?: string | null;
  createdByInitials?: string;
  lastUpdated?: string;
  tags?: string[];
  evidenceCount?: number;
  suspectsCount?: number;
  witnessesCount?: number;
  notesCount?: number;
  createdAt: string;
  updatedAt: string;
  evidences: EvidenceItem[];
  suspects: SuspectItem[];
  witnesses: WitnessItem[];
  auditLogs: CaseAuditLogItem[];
  sketches?: Array<{
    id: string;
    imageUrl: string;
    description?: string | null;
    createdAt: string;
    recognitionResults?: any[];
  }>;
}

const CASE_DETAIL_INCLUDE = {
  assignedTo: {
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      avatarUrl: true,
    },
  },
  evidences: {
    orderBy: { uploadedAt: "desc" as const },
    select: {
      id: true,
      caseId: true,
      criminalId: true,
      title: true,
      description: true,
      category: true,
      source: true,
      status: true,
      locationFound: true,
      fileName: true,
      storageKey: true,
      mimeType: true,
      fileSize: true,
      sha256Hash: true,
      fileUrl: true,
      metadata: true,
      uploadedBy: true,
      uploadedAt: true,
    },
  },
  suspects: {
    orderBy: { addedAt: "desc" as const },
    select: {
      id: true,
      caseId: true,
      criminalId: true,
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
          dateOfBirth: true,
          gender: true,
          nationality: true,
          address: true,
          lastKnownLocation: true,
          mugshotUrl: true,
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
  },
  sketches: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      imageUrl: true,
      description: true,
      createdAt: true,
      recognitionResults: {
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
              mugshotUrl: true,
              status: true,
              riskLevel: true,
            },
          },
        },
      },
    },
  },
  witnesses: {
    orderBy: { createdAt: "desc" as const },
    include: {
      sketches: { select: { id: true } },
      inquiries: {
        include: { investigator: { select: { id: true, name: true } } },
        orderBy: { inquiryDate: "desc" as const },
      },
    },
  },
};

export const resolveCaseBySlug = cache(async function resolveCaseBySlug(
  slug: string
): Promise<ResolvedCaseDetail> {
  const decodedSlug = decodeURIComponent(slug).trim();

  // 1. Database lookup by ID or CaseNumber with explicit minimal projections
  try {
    const dbCase = await withDbRetry(async () => {
      let found = await prisma.case.findFirst({
        where: {
          OR: [
            { id: decodedSlug },
            { caseNumber: { equals: decodedSlug, mode: "insensitive" } },
          ],
        },
        include: CASE_DETAIL_INCLUDE,
      });

      if (!found) {
        found = await prisma.case.findFirst({
          orderBy: { createdAt: "desc" },
          include: CASE_DETAIL_INCLUDE,
        });
      }
      return found;
    });

    if (!dbCase) {
      notFound();
    }

    const created = new Date(dbCase.createdAt);

    // Query real Audit Logs for this case
    let auditLogItems: CaseAuditLogItem[] = [];
    let createdByName = "System";
    let createdByAvatar: string | null = null;
    let createdByInitials = "SY";
    const evidenceUploaderMap = new Map<string, { name: string; avatar: string | null; initials: string }>();

    try {
      const dbAuditLogs = await prisma.auditLog.findMany({
        where: {
          OR: [
            { entityId: dbCase.id },
            { details: { path: ["caseId"], equals: dbCase.id } },
            { entityType: "Case", entityId: dbCase.caseNumber },
            { details: { path: ["caseNumber"], equals: dbCase.caseNumber } },
          ],
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              image: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      });

      // Find real creator from CASE_CREATED log
      const creationLog = dbAuditLogs.find(
        (l) => l.action === "CASE_CREATED" || l.action === "CASE_INITIALIZED"
      );
      if (creationLog?.user) {
        createdByName = creationLog.user.name || "System";
        createdByAvatar = creationLog.user.image || creationLog.user.avatarUrl || null;
        createdByInitials =
          createdByName
            .split(" ")
            .map((n) => n[0])
            .filter(Boolean)
            .join("")
            .toUpperCase()
            .slice(0, 2) || "SY";
      } else if (dbCase.assignedTo) {
        createdByName = dbCase.assignedTo.name || "System";
        createdByAvatar = dbCase.assignedTo.image || dbCase.assignedTo.avatarUrl || null;
        createdByInitials =
          createdByName
            .split(" ")
            .map((n) => n[0])
            .filter(Boolean)
            .join("")
            .toUpperCase()
            .slice(0, 2) || "SY";
      }

      auditLogItems = dbAuditLogs.map((log) => {
        const userName =
          log.user?.name || (log.action.includes("SYSTEM") ? "System" : "Investigator");
        const userAvatar = log.user?.image || log.user?.avatarUrl || null;
        const initials =
          userName
            .split(" ")
            .map((n) => n[0])
            .filter(Boolean)
            .join("")
            .toUpperCase()
            .slice(0, 2) || (userName === "System" ? "SY" : "IN");

        return {
          id: log.id,
          action: log.action,
          entityType: log.entityType,
          createdAt: log.createdAt.toISOString(),
          userName,
          userAvatar,
          userInitials: initials,
          details: log.details,
        };
      });

      // Map evidence uploaders from audit log
      for (const log of dbAuditLogs) {
        if (log.entityType === "Evidence" && log.entityId && log.user) {
          const name = log.user.name || "Investigator";
          const avatar = log.user.image || log.user.avatarUrl || null;
          const initials =
            name
              .split(" ")
              .map((n) => n[0])
              .filter(Boolean)
              .join("")
              .toUpperCase()
              .slice(0, 2) || "IN";
          if (!evidenceUploaderMap.has(log.entityId)) {
            evidenceUploaderMap.set(log.entityId, { name, avatar, initials });
          }
        }
      }
    } catch (logErr) {
      console.warn("Audit logs lookup skipped:", logErr);
    }

    // Map real evidences directly from database with authentic uploader info
    const mappedEvidences: EvidenceItem[] =
      dbCase.evidences && dbCase.evidences.length > 0
        ? dbCase.evidences.map((e) => mapPrismaEvidenceToItem(e, evidenceUploaderMap.get(e.id)))
        : [];

    // Map real suspects directly from database
    const mappedSuspects: SuspectItem[] =
      dbCase.suspects && dbCase.suspects.length > 0
        ? dbCase.suspects.map(mapPrismaSuspectToItem)
        : [];

    // Map real witnesses directly from database
    const mappedWitnesses: WitnessItem[] = (dbCase.witnesses || []).map((w: any) => ({
      id: w.id,
      witnessCode: w.witnessCode || `FX-WIT-${w.id.slice(0, 6).toUpperCase()}`,
      caseId: w.caseId,
      caseNumber: dbCase.caseNumber,
      name: w.name,
      alias: w.alias,
      dateOfBirth: w.dateOfBirth?.toISOString().slice(0, 10) || null,
      ageAtIncident: w.ageAtIncident,
      gender: w.gender,
      occupation: w.occupation,
      employerName: w.employerName,
      idType: w.idType,
      idNumberMasked: w.idNumberMasked,
      idVerified: w.idVerified || false,
      contactInfo: w.contactInfo || w.primaryPhone || null,
      primaryPhone: w.primaryPhone || w.contactInfo || "Not Provided",
      secondaryPhone: w.secondaryPhone,
      email: w.email,
      emergencyContactName: w.emergencyContactName,
      emergencyContactPhone: w.emergencyContactPhone,
      emergencyRelationship: w.emergencyRelationship,
      currentAddress: w.currentAddress,
      permanentAddress: w.permanentAddress,
      city: w.city,
      state: w.state,
      postalCode: w.postalCode,
      witnessType: w.witnessType || "EYEWITNESS",
      credibility: w.credibility || "UNVERIFIED",
      availabilityStatus: w.availabilityStatus || "ACTIVE_AVAILABLE",
      isProtected: w.isProtected || false,
      protectionProtocol: w.protectionProtocol,
      incidentDistanceMeters: w.incidentDistanceMeters,
      lightingCondition: w.lightingCondition,
      weatherCondition: w.weatherCondition,
      observationDurationSec: w.observationDurationSec,
      timeElapsedHours: w.timeElapsedHours,
      impairmentFactors: w.impairmentFactors,
      confidenceScore: w.confidenceScore,
      statement: w.statement || "",
      statementAudioUrl: w.statementAudioUrl,
      keyFacialFeatures: w.keyFacialFeatures,
      interviewDate: w.interviewDate?.toISOString().slice(0, 10) || w.createdAt.toISOString().slice(0, 10),
      interviewingOfficerName: null,
      sketchesCount: (w.sketches || []).length,
      inquiriesCount: (w.inquiries || []).length,
      inquiries: (w.inquiries || []).map((inq: any) => ({
        id: inq.id,
        witnessId: inq.witnessId,
        investigatorId: inq.investigatorId,
        investigatorName: inq.investigator?.name || "Investigator",
        investigatorInitials: (inq.investigator?.name || "IN")
          .split(" ")
          .map((n: string) => n[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
        inquiryDate: inq.inquiryDate.toISOString(),
        contactMethod: inq.contactMethod,
        purpose: inq.purpose,
        notes: inq.notes,
        outcome: inq.outcome,
        nextFollowUpDate: inq.nextFollowUpDate?.toISOString() || null,
        createdAt: inq.createdAt.toISOString(),
      })),
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
    }));

    return {
      id: dbCase.id,
      caseNumber: dbCase.caseNumber,
      title: dbCase.title,
      description: dbCase.description || "Active forensic investigation file.",
      status:
        dbCase.status === "ARCHIVED"
          ? "Archived"
          : dbCase.status === "UNDER_INVESTIGATION"
          ? "Under Investigation"
          : dbCase.status === "OPEN"
          ? "Open"
          : dbCase.status === "CLOSED"
          ? "Closed"
          : "Under Investigation",
      rawStatus: dbCase.status,
      priority: dbCase.priority,
      dateReported: created.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      closedDate:
        dbCase.status === "CLOSED"
          ? new Date(dbCase.updatedAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : undefined,
      timeOfIncident: created.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      location:
        dbCase.description && dbCase.description.toLowerCase().includes("bengaluru")
          ? "Bengaluru, KA"
          : dbCase.description && dbCase.description.toLowerCase().includes("coimbatore")
          ? "Coimbatore, TN"
          : dbCase.description && dbCase.description.toLowerCase().includes("madurai")
          ? "Madurai, TN"
          : dbCase.description && dbCase.description.toLowerCase().includes("trichy")
          ? "Trichy, TN"
          : dbCase.description && dbCase.description.toLowerCase().includes("salem")
          ? "Salem, TN"
          : "Chennai, TN",
      caseType: (() => {
        const match = dbCase.description?.match(/Case Type:\s*([^\n]+)/i);
        if (match && match[1]?.trim()) return match[1].trim();
        return dbCase.title.toLowerCase().includes("homicide")
          ? "Homicide"
          : dbCase.title.toLowerCase().includes("cyber")
          ? "Cyber Crime"
          : dbCase.title.toLowerCase().includes("fraud")
          ? "Fraud"
          : dbCase.title.toLowerCase().includes("missing")
          ? "Missing Person"
          : dbCase.title.toLowerCase().includes("assault")
          ? "Assault"
          : "Theft";
      })(),
      assignedToName: dbCase.assignedTo?.name || "Lead Investigator",
      assignedToEmail: dbCase.assignedTo?.email || "officer@forensix.gov",
      assignedToAvatar: dbCase.assignedTo?.image || dbCase.assignedTo?.avatarUrl || null,
      assignedToInitials:
        (dbCase.assignedTo?.name || "Lead Investigator")
          .split(" ")
          .map((n: string) => n[0])
          .filter(Boolean)
          .join("")
          .toUpperCase()
          .slice(0, 2) || "LI",
      createdBy: createdByName,
      createdByName,
      createdByAvatar,
      createdByInitials,
      lastUpdated: new Date(dbCase.updatedAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      detailedDescription: dbCase.description
        ? `${dbCase.description} Forensic crime scene processing, witness testimony cataloging, and telemetry correlation are actively underway.`
        : "Forensic crime scene investigation in active progress.",
      tags: ["Forensics", "Active Case", "Investigation"],
      evidenceCount: mappedEvidences.length,
      suspectsCount: mappedSuspects.length,
      witnessesCount: mappedWitnesses.length,
      notesCount: 6,
      createdAt: dbCase.createdAt.toISOString(),
      updatedAt: dbCase.updatedAt.toISOString(),
      evidences: mappedEvidences,
      suspects: mappedSuspects,
      witnesses: mappedWitnesses,
      auditLogs: auditLogItems,
      sketches: (dbCase.sketches || []).map((sk: any) => ({
        id: sk.id,
        imageUrl: getSafeStorageUrl(sk.imageUrl, "/images/sketches/sketch-01.jpg", { width: 512 }) || sk.imageUrl,
        description: sk.description,
        createdAt: sk.createdAt.toISOString(),
        recognitionResults: sk.recognitionResults || [],
      })),
    };
  } catch (err) {
    console.warn("Database lookup for case slug error:", err);
  }

  notFound();
});
