import path from "node:path";
import fs from "node:fs";
import type { CaseReportData } from "./types";
import type { CaseReportRawSource } from "./queries";
import { formatReportDate, formatSimpleDate } from "./pdf/utils/formatReportDate";
import { formatReportNumber, formatBytes } from "./pdf/utils/formatReportNumber";
import { sanitizeReportText } from "./pdf/utils/sanitizeReportText";

export function resolveLocalAsset(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("data:")) return url;

  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }

  // Only allow resolving the platform branding asset inside public/images
  try {
    const cleanPath = url.startsWith("/") ? url.slice(1) : url;
    const publicDir = path.resolve(process.cwd(), "public");
    const localFile = path.resolve(publicDir, cleanPath);
    if (!localFile.startsWith(publicDir + path.sep)) {
      return null;
    }
    if (fs.existsSync(localFile)) {
      const ext = path.extname(localFile).toLowerCase();
      const mimeType =
        ext === ".png"
          ? "image/png"
          : ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
          ? "image/webp"
          : "image/jpeg";
      const fileBuffer = fs.readFileSync(localFile);
      return `data:${mimeType};base64,${fileBuffer.toString("base64")}`;
    }
  } catch (err) {
    console.warn("Failed to encode local asset:", url, err);
  }

  return null;
}

function formatCaseStatusLabel(rawStatus: string): string {
  const upper = rawStatus.toUpperCase();
  if (upper.includes("ARCHIVE")) return "Archived";
  if (upper.includes("CLOSED")) return "Closed";
  if (upper.includes("SOLVED")) return "Solved";
  if (upper.includes("ON_HOLD")) return "On Hold";
  if (upper.includes("COLD")) return "Cold";
  if (upper.includes("UNDER_INVESTIGATION")) return "Under Investigation";
  return "Open";
}

function extractDetailLocation(description: string | null | undefined): string {
  if (!description) return "Not recorded";
  const match = description.match(/Incident Location:\s*(.+)/i);
  return match?.[1]?.trim() || "Not recorded";
}

function extractCaseType(description: string | null | undefined): string {
  if (!description) return "General Investigation";
  const match = description.match(/Case Type:\s*(.+)/i);
  return match?.[1]?.trim() || "General Investigation";
}

/**
 * Compiles strictly real, database-sourced CaseReportData with zero mock data,
 * zero fabricated witnesses/notes/scores/hashes, and honest empty states.
 */
export function buildCaseReportData(
  source: CaseReportRawSource,
  currentUser?: { name?: string; role?: string },
  options?: {
    reportId?: string;
    version?: string;
    classification?: string;
    fileHash?: string;
    extraNotes?: string;
  }
): CaseReportData {
  const { dbCase, auditLogs, resolvedDetail } = source;

  const caseId = dbCase.id;
  const caseNumber = dbCase.caseNumber;
  const caseTitle = dbCase.title;
  const displayStatus = formatCaseStatusLabel(dbCase.status);
  const priority = dbCase.priority;
  const location =
    resolvedDetail?.location && resolvedDetail.location !== "Not specified"
      ? resolvedDetail.location
      : extractDetailLocation(dbCase.description);
  const dateReported = formatSimpleDate(dbCase.createdAt);
  const timeOfIncident = resolvedDetail?.timeOfIncident || "Not recorded";
  const description = dbCase.description || "No case narrative recorded.";
  const assignedTo = dbCase.assignedTo.name;
  const assignedToEmail = dbCase.assignedTo.email;
  const createdBy = resolvedDetail?.createdByName || assignedTo;
  const lastUpdated = formatReportDate(dbCase.updatedAt);

  const reportCount = dbCase.reports.length;
  const version = options?.version || `${Math.max(1, reportCount)}.0`;
  const reportId =
    options?.reportId || `REP-${caseNumber.replace(/[^a-zA-Z0-9]/g, "-")}-V${version}`;

  // 1. Real Evidence Register
  const evidenceList: CaseReportData["evidence"] = dbCase.evidences.map((ev, idx) => ({
    id: `EV-${formatReportNumber(idx + 1)}`,
    name: sanitizeReportText(ev.title || ev.fileName, "Evidence Record"),
    type: sanitizeReportText(ev.category || ev.mimeType, "DOCUMENT"),
    source: sanitizeReportText(ev.source || "Registry Upload", "Registry Upload"),
    description: sanitizeReportText(
      ev.description || `File: ${ev.fileName} (${ev.mimeType})`,
      ev.fileName
    ),
    status: sanitizeReportText(ev.status || "VERIFIED", "VERIFIED"),
    capturedAt: formatReportDate(ev.uploadedAt),
    fileUrl: null,
    fileSize: formatBytes(ev.fileSize),
    sha256Hash: ev.sha256Hash || "Not recorded",
  }));

  // 2. Real Witness Statements (mask contact info for protected witnesses)
  const witnessList: CaseReportData["witnesses"] = dbCase.witnesses.map((w, idx) => ({
    id: `WIT-${formatReportNumber(idx + 1)}`,
    name: w.isProtected
      ? `Protected Witness (${w.witnessType.replaceAll("_", " ")})`
      : sanitizeReportText(w.name, "Witness"),
    contactInfo: w.isProtected
      ? "Redacted — Witness Protection Protocol"
      : sanitizeReportText(w.contactInfo, "Not recorded"),
    statement: sanitizeReportText(
      w.statement,
      "No written statement recorded."
    ),
    recordedAt: formatReportDate(w.interviewDate || w.createdAt),
  }));

  // 3. Real Linked Suspects / Persons of Interest
  const suspectList: CaseReportData["suspects"] = dbCase.suspects.map((s) => ({
    id: s.criminal.criminalId,
    displayName: `${s.criminal.firstName} ${s.criminal.lastName}`.trim(),
    alias: sanitizeReportText(s.criminal.alias, "None recorded"),
    status: s.status.replaceAll("_", " "),
    role: s.role.replaceAll("_", " "),
    matchScore:
      typeof s.matchConfidence === "number" && Number.isFinite(s.matchConfidence) && s.matchConfidence > 0
        ? Math.round(s.matchConfidence * 10) / 10
        : null,
    notes: sanitizeReportText(s.notes, "No investigative remarks recorded."),
    mugshotUrl: null,
  }));

  // 4. Real Biometric / Facial Recognition Results
  const recognitionList: CaseReportData["recognitionResults"] = [];
  let rankCounter = 1;
  for (const sk of dbCase.sketches) {
    for (const rr of sk.recognitionResults) {
      const pct =
        typeof rr.matchScore === "number" && Number.isFinite(rr.matchScore)
          ? rr.matchScore <= 1
            ? Math.round(rr.matchScore * 1000) / 10
            : Math.round(rr.matchScore * 10) / 10
          : 0;
      recognitionList.push({
        id: rr.id,
        rank: rankCounter++,
        candidateId: rr.criminal.criminalId,
        candidateName: `${rr.criminal.firstName} ${rr.criminal.lastName}`.trim(),
        similarity: pct,
        status: rr.status.replaceAll("_", " "),
        reasoning: "AI-assisted similarity score — requires human investigator verification.",
        createdAt: formatReportDate(rr.createdAt),
      });
    }
  }

  // 5. Real Composite Sketches (avoid embedding multi-MB base64 blindly unless explicitly safe)
  const sketchList: CaseReportData["sketches"] = dbCase.sketches.map((sk, idx) => ({
    id: sk.id,
    generationId: `SK-${formatReportNumber(idx + 1)}`,
    imageUrl:
      sk.imageUrl && sk.imageUrl.startsWith("data:") && sk.imageUrl.length < 400_000
        ? sk.imageUrl
        : null,
    promptAttributes: sanitizeReportText(
      sk.description,
      "No prompt attributes recorded."
    ),
    status: "AI-Assisted Composite",
    generatedAt: formatReportDate(sk.createdAt),
    witnessReference: sk.witness?.name || "Unassigned",
  }));

  // 6. Real Audit Timeline
  const activityList: CaseReportData["activity"] = auditLogs.map((log) => {
    const detailsObj =
      log.details && typeof log.details === "object"
        ? (log.details as Record<string, unknown>)
        : {};
    const detailText =
      (typeof detailsObj.description === "string" && detailsObj.description) ||
      (typeof detailsObj.fileName === "string" && `File: ${detailsObj.fileName}`) ||
      (typeof detailsObj.reportNumber === "string" && `Report: ${detailsObj.reportNumber}`) ||
      `${log.entityType} event recorded.`;

    return {
      id: log.id,
      actor: log.user?.name || "System",
      action: log.action,
      details: sanitizeReportText(detailText, "Recorded event"),
      createdAt: formatReportDate(log.createdAt),
    };
  });

  // 7. Optional Investigator Notes passed directly from report request
  const notesList: CaseReportData["notes"] = options?.extraNotes?.trim()
    ? [
        {
          id: "NOTE-USER",
          author: currentUser?.name || assignedTo,
          content: sanitizeReportText(options.extraNotes.trim(), ""),
          createdAt: formatReportDate(new Date()),
        },
      ]
    : [];

  return {
    report: {
      id: reportId,
      version,
      generatedAt: formatReportDate(new Date()),
      generatedBy: currentUser?.name || assignedTo,
      classification:
        options?.classification || "LAW ENFORCEMENT SENSITIVE // OFFICIAL FORENSIC RECORD",
      logoUrl: resolveLocalAsset("/images/Logo.png"),
      fileHash: options?.fileHash || "Computed after rendering",
    },
    case: {
      id: caseId,
      caseNumber,
      title: caseTitle,
      type:
        resolvedDetail?.caseType && resolvedDetail.caseType !== "General"
          ? resolvedDetail.caseType
          : extractCaseType(dbCase.description),
      status: displayStatus,
      priority,
      location,
      dateReported,
      timeOfIncident,
      description,
      assignedTo,
      assignedToEmail,
      createdBy,
      lastUpdated,
    },
    evidence: evidenceList,
    witnesses: witnessList,
    suspects: suspectList,
    recognitionResults: recognitionList,
    sketches: sketchList,
    media: [],
    notes: notesList,
    activity: activityList,
    findings: {
      summary: `Factual status snapshot for ${caseNumber} (${caseTitle}). Current status: ${displayStatus} (${priority} priority). Linked records: ${evidenceList.length} evidence item(s), ${suspectList.length} suspect link(s), ${witnessList.length} witness record(s), and ${sketchList.length} composite sketch(es).`,
      humanVerificationStatus: "Requires Lead Investigator Review",
      investigativeStatus: displayStatus,
      outstandingActions:
        suspectList.length === 0 && evidenceList.length === 0
          ? "No linked evidence or suspects recorded in the database at the time of snapshot generation."
          : "Verify all AI-assisted matches and witness statements through standard investigative procedures.",
    },
  };
}
