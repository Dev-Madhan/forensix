import { z } from "zod";

export const REPORT_TYPES = [
  "CASE_REPORT",
  "SUSPECT_PROFILE",
  "DATABASE_SEARCH",
  "ANALYTICS_REPORT",
  "EVIDENCE_REPORT",
  "SYSTEM_ACTIVITY",
] as const;
export type ForensicReportType = (typeof REPORT_TYPES)[number];

export const REPORT_STATUSES = [
  "COMPLETED",
  "PROCESSING",
  "PENDING",
  "FAILED",
  "ARCHIVED",
] as const;
export type ForensicReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_FORMATS = ["PDF", "DOCX", "CSV"] as const;
export type ForensicReportFormat = (typeof REPORT_FORMATS)[number];

export const REPORT_CLASSIFICATIONS = [
  "UNCLASSIFIED",
  "INTERNAL",
  "LAW_ENFORCEMENT_SENSITIVE",
  "CONFIDENTIAL",
  "RESTRICTED",
] as const;
export type ForensicReportClassification = (typeof REPORT_CLASSIFICATIONS)[number];

export const CLASSIFICATION_RANK: Record<ForensicReportClassification, number> = {
  UNCLASSIFIED: 0,
  INTERNAL: 1,
  LAW_ENFORCEMENT_SENSITIVE: 2,
  CONFIDENTIAL: 3,
  RESTRICTED: 4,
};

/**
 * Maximum classification an investigator role is permitted to view or assign.
 */
export function getMaxClassificationForRole(role: string): ForensicReportClassification {
  const normalized = role.toUpperCase();
  if (normalized === "ADMIN") return "RESTRICTED";
  if (normalized === "INVESTIGATOR") return "CONFIDENTIAL";
  return "LAW_ENFORCEMENT_SENSITIVE";
}

export function getPermittedClassifications(role: string): ForensicReportClassification[] {
  const maxRank = CLASSIFICATION_RANK[getMaxClassificationForRole(role)];
  return REPORT_CLASSIFICATIONS.filter((c) => CLASSIFICATION_RANK[c] <= maxRank);
}

export function canAccessClassification(
  role: string,
  classification: ForensicReportClassification
): boolean {
  return (
    CLASSIFICATION_RANK[classification] <=
    CLASSIFICATION_RANK[getMaxClassificationForRole(role)]
  );
}

/**
 * Computes the minimum permitted confidentiality level from source record sensitivity
 * so reports cannot be downgraded below the sensitivity of their included records.
 */
export function getMinimumClassificationForSource(source: {
  casePriority?: string | null;
  criminalRiskLevel?: string | null;
  hasProtectedWitness?: boolean;
}): ForensicReportClassification {
  if (source.hasProtectedWitness) return "CONFIDENTIAL";
  const priority = (source.casePriority || "").toUpperCase();
  const risk = (source.criminalRiskLevel || "").toUpperCase();
  if (priority === "CRITICAL" || risk === "CRITICAL") {
    return "CONFIDENTIAL";
  }
  if (priority === "HIGH" || risk === "HIGH") {
    return "LAW_ENFORCEMENT_SENSITIVE";
  }
  return "INTERNAL";
}

export const REPORT_SECTIONS = [
  "executive_summary",
  "case_information",
  "investigation_details",
  "investigation_timeline",
  "suspect_information",
  "evidence_details",
  "forensic_analysis",
  "witness_statements",
  "attachments",
  "investigator_notes",
  "activity_logs",
  "conclusion",
] as const;
export type ReportSectionId = (typeof REPORT_SECTIONS)[number];

export const REPORT_SECTION_META: Array<{
  id: ReportSectionId;
  label: string;
  description: string;
  relevantTypes: ForensicReportType[];
  mandatory?: boolean;
}> = [
  {
    id: "executive_summary",
    label: "Executive Summary",
    description: "Factual overview of report scope, status, and verified record counts.",
    relevantTypes: [...REPORT_TYPES],
    mandatory: true,
  },
  {
    id: "case_information",
    label: "Case Information",
    description: "Case identifier, status, priority, dates, and assigned officer.",
    relevantTypes: ["CASE_REPORT", "EVIDENCE_REPORT", "SUSPECT_PROFILE"],
  },
  {
    id: "investigation_details",
    label: "Investigation Details",
    description: "Case narrative, location notes, and linked inquiry activity.",
    relevantTypes: ["CASE_REPORT", "EVIDENCE_REPORT"],
  },
  {
    id: "investigation_timeline",
    label: "Investigation Timeline",
    description: "Chronological events from recorded case audit entries.",
    relevantTypes: ["CASE_REPORT", "SYSTEM_ACTIVITY", "ANALYTICS_REPORT"],
  },
  {
    id: "suspect_information",
    label: "Suspect Information",
    description: "Authorized subject profiles, status, risk level, and aliases.",
    relevantTypes: ["CASE_REPORT", "SUSPECT_PROFILE", "DATABASE_SEARCH"],
  },
  {
    id: "evidence_details",
    label: "Evidence Summary",
    description: "Registered exhibits, file metadata, categories, and SHA-256 hashes.",
    relevantTypes: ["CASE_REPORT", "EVIDENCE_REPORT"],
  },
  {
    id: "forensic_analysis",
    label: "AI-Assisted Findings",
    description: "Composite sketch metadata and similarity scores (clearly AI-tagged).",
    relevantTypes: ["CASE_REPORT", "SUSPECT_PROFILE", "ANALYTICS_REPORT"],
  },
  {
    id: "witness_statements",
    label: "Witness Statements",
    description: "Recorded witness accounts preserving source uncertainty.",
    relevantTypes: ["CASE_REPORT"],
  },
  {
    id: "attachments",
    label: "Attachments & References",
    description: "Inventory of authorized linked storage keys and file references.",
    relevantTypes: ["CASE_REPORT", "EVIDENCE_REPORT", "SUSPECT_PROFILE"],
  },
  {
    id: "investigator_notes",
    label: "Investigator Notes",
    description: "Supplemental notes entered during report generation.",
    relevantTypes: [...REPORT_TYPES],
  },
  {
    id: "activity_logs",
    label: "Activity Logs",
    description: "System audit trail entries within the selected date window.",
    relevantTypes: ["CASE_REPORT", "SYSTEM_ACTIVITY", "ANALYTICS_REPORT", "DATABASE_SEARCH"],
  },
  {
    id: "conclusion",
    label: "Conclusion",
    description: "Documented status and review requirements (no fabricated outcomes).",
    relevantTypes: ["CASE_REPORT", "SUSPECT_PROFILE", "EVIDENCE_REPORT", "ANALYTICS_REPORT"],
  },
];

export const REPORT_TYPE_LABEL: Record<ForensicReportType, string> = {
  CASE_REPORT: "Case Report",
  SUSPECT_PROFILE: "Suspect Profile",
  DATABASE_SEARCH: "Database Report",
  ANALYTICS_REPORT: "Analytics Report",
  EVIDENCE_REPORT: "Evidence Report",
  SYSTEM_ACTIVITY: "Other",
};

export const REPORT_TYPE_FULL_LABEL: Record<ForensicReportType, string> = {
  CASE_REPORT: "Case Report",
  SUSPECT_PROFILE: "Suspect Profile",
  DATABASE_SEARCH: "Database Search Report",
  ANALYTICS_REPORT: "Analytics Report",
  EVIDENCE_REPORT: "Evidence Report",
  SYSTEM_ACTIVITY: "System Activity Report",
};

export const REPORT_STATUS_LABEL: Record<ForensicReportStatus, string> = {
  COMPLETED: "Completed",
  PROCESSING: "Processing",
  PENDING: "Pending",
  FAILED: "Failed",
  ARCHIVED: "Archived",
};

export const CLASSIFICATION_LABEL: Record<ForensicReportClassification, string> = {
  UNCLASSIFIED: "Unclassified",
  INTERNAL: "Internal Use",
  LAW_ENFORCEMENT_SENSITIVE: "Law Enforcement Sensitive",
  CONFIDENTIAL: "Confidential",
  RESTRICTED: "Restricted Disclosure",
};

export const CLASSIFICATION_SHORT_LABEL: Record<ForensicReportClassification, string> = {
  UNCLASSIFIED: "Unclassified",
  INTERNAL: "Internal",
  LAW_ENFORCEMENT_SENSITIVE: "LES",
  CONFIDENTIAL: "Confidential",
  RESTRICTED: "Restricted",
};

export interface ReportSectionSnapshot {
  id: ReportSectionId;
  title: string;
  sourceKind: "verified_record" | "witness_statement" | "investigator_note" | "ai_analysis";
  summary: string;
  itemCount?: number;
  rows?: Array<{ label: string; value: string }>;
  table?: {
    columns: string[];
    rows: string[][];
  };
}

export interface ReportVersionSummary {
  id: string;
  reportNumber: string;
  version: number;
  status: ForensicReportStatus;
  format: ForensicReportFormat;
  createdAt: string;
  generatedByName: string;
  sourceDataTimestamp: string | null;
  sha256Hash: string | null;
}

export interface StoredReportEnvelope {
  schemaVersion: 1;
  reportNumber: string;
  version: number;
  parentReportId: string | null;
  previousVersionId: string | null;
  sourceDataTimestamp: string | null;
  idempotencyKey: string | null;
  type: ForensicReportType;
  description: string;
  status: ForensicReportStatus;
  format: ForensicReportFormat;
  classification: ForensicReportClassification;
  scope: "CASE" | "CRIMINAL" | "SYSTEM";
  relatedRecordId: string | null;
  relatedRecordLabel: string | null;
  relatedCaseNumber: string | null;
  storageKey: string | null;
  fileSize: number | null;
  sha256Hash: string | null;
  dateRange: {
    from: string | null;
    to: string | null;
  };
  includedSections: ReportSectionId[];
  sectionCounts: Partial<Record<ReportSectionId, number>>;
  notes: string;
  isAiGenerated: boolean;
  completedAt: string | null;
  exportedAt: string | null;
  exportCount: number;
  archivedAt: string | null;
  errorMessage: string | null;
  sections: ReportSectionSnapshot[];
}

export interface ReportListItem {
  id: string;
  reportNumber: string;
  version: number;
  parentReportId: string | null;
  previousVersionId: string | null;
  sourceDataTimestamp: string | null;
  isLatestVersion: boolean;
  sourceUpdatedSinceGeneration: boolean;
  title: string;
  description: string;
  type: ForensicReportType;
  status: ForensicReportStatus;
  format: ForensicReportFormat;
  classification: ForensicReportClassification;
  scope: "CASE" | "CRIMINAL" | "SYSTEM";
  caseId: string;
  relatedCaseNumber: string | null;
  relatedRecordId: string | null;
  relatedRecordLabel: string | null;
  authorId: string;
  generatedByName: string;
  generatedByRole: string;
  generatedByEmail: string;
  fileUrl: string | null;
  storageAvailable: boolean;
  fileSize: number | null;
  sha256Hash: string | null;
  exportCount: number;
  exportedAt: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  errorMessage: string | null;
  isAiGenerated: boolean;
  createdAt: string;
  updatedAt: string;
  canDelete: boolean;
  canArchive: boolean;
  canEdit: boolean;
}

export interface ReportDetailItem extends ReportListItem {
  notes: string;
  dateRange: {
    from: string | null;
    to: string | null;
  };
  includedSections: ReportSectionId[];
  sectionCounts: Partial<Record<ReportSectionId, number>>;
  sections: ReportSectionSnapshot[];
  versionHistory: ReportVersionSummary[];
}

export interface RelatedRecordSummary {
  recordId: string;
  label: string;
  caseNumber: string | null;
  suggestedTitle: string;
  sourceDataTimestamp: string;
  minClassification: ForensicReportClassification;
  hasProtectedWitness: boolean;
  counts: Partial<Record<ReportSectionId, number>>;
}

export interface ReportsOverviewPoint {
  key: string;
  label: string;
  generated: number;
  exported: number;
  uniqueUsers: number;
}

export interface ReportTypeSlice {
  type: ForensicReportType;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface ReportStatMetric {
  value: number;
  previousValue: number;
  deltaPercent: number | null;
  trend: "up" | "down" | "neutral";
  comparisonLabel: string;
}

export interface ReportsDashboardStats {
  totalReports: ReportStatMetric;
  reportsGenerated: ReportStatMetric;
  reportsExported: ReportStatMetric;
  activeUsers: ReportStatMetric;
  overviewSeries: ReportsOverviewPoint[];
  typeDistribution: ReportTypeSlice[];
  range: ReportRangeKey;
  granularity: "day" | "week" | "month";
  rangeDescription: string;
  authors: Array<{ id: string; name: string; role: string }>;
  generatedToday?: number;
  generatedThisMonth?: number;
  archivedCount?: number;
  failedCount?: number;
}

export const REPORT_RANGES = [
  "7d",
  "30d",
  "3m",
  "6m",
  "10m",
  "12m",
  "custom",
] as const;
export type ReportRangeKey = (typeof REPORT_RANGES)[number];

export const generateReportSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Report title must be at least 3 characters.")
    .max(140, "Report title must not exceed 140 characters."),
  type: z.enum(REPORT_TYPES),
  relatedRecordId: z.string().trim().max(120).optional().nullable(),
  dateFrom: z.string().trim().optional().nullable(),
  dateTo: z.string().trim().optional().nullable(),
  includedSections: z
    .array(z.enum(REPORT_SECTIONS))
    .min(1, "Select at least one section to include."),
  format: z.enum(REPORT_FORMATS),
  classification: z.enum(REPORT_CLASSIFICATIONS),
  notes: z.string().trim().max(2000, "Notes must not exceed 2,000 characters.").optional(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
});

export type GenerateReportInput = z.infer<typeof generateReportSchema>;

export const REPORT_TYPE_COLORS: Record<ForensicReportType, string> = {
  CASE_REPORT: "#665AEF",
  SUSPECT_PROFILE: "#3B82F6",
  DATABASE_SEARCH: "#10B981",
  ANALYTICS_REPORT: "#F59E0B",
  EVIDENCE_REPORT: "#EF4444",
  SYSTEM_ACTIVITY: "#71717A",
};

export function buildSuggestedReportTitle(
  type: ForensicReportType,
  recordLabel?: string | null
): string {
  const typeLabel = REPORT_TYPE_FULL_LABEL[type];
  if (!recordLabel || recordLabel === "All Authorized Records") {
    return `${typeLabel} — ${new Date().toISOString().slice(0, 10)}`;
  }
  const clean = recordLabel.trim().slice(0, 95);
  return `${typeLabel}: ${clean}`.slice(0, 140);
}

/**
 * Computes percentage delta safely without ever producing Infinity or NaN.
 */
export function computeSafeTrend(
  current: number,
  previous: number,
  comparisonLabel = "from last month"
): ReportStatMetric {
  if (previous <= 0) {
    return {
      value: current,
      previousValue: previous,
      deltaPercent: current === 0 ? 0 : null,
      trend: current > 0 ? "up" : "neutral",
      comparisonLabel: current > 0 ? "new this period" : comparisonLabel,
    };
  }
  const raw = Math.round(((current - previous) / previous) * 100);
  return {
    value: current,
    previousValue: previous,
    deltaPercent: raw,
    trend: raw > 0 ? "up" : raw < 0 ? "down" : "neutral",
    comparisonLabel,
  };
}

/**
 * Parses `Report.content` into a strongly typed StoredReportEnvelope.
 * Gracefully handles legacy plain-text and v1 rows without version fields.
 */
export function parseReportEnvelope(
  rawContent: string,
  fallback: {
    id: string;
    title: string;
    caseNumber?: string | null;
    createdAt: Date;
    fileUrl?: string | null;
  }
): StoredReportEnvelope {
  if (rawContent && rawContent.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawContent) as Partial<StoredReportEnvelope>;
      if (parsed && parsed.schemaVersion === 1 && parsed.type && REPORT_TYPES.includes(parsed.type)) {
        return {
          schemaVersion: 1,
          reportNumber: parsed.reportNumber || deriveFallbackReportNumber(fallback.id, fallback.createdAt),
          version: typeof parsed.version === "number" && parsed.version >= 1 ? parsed.version : 1,
          parentReportId: parsed.parentReportId ?? null,
          previousVersionId: parsed.previousVersionId ?? null,
          sourceDataTimestamp: parsed.sourceDataTimestamp ?? null,
          idempotencyKey: parsed.idempotencyKey ?? null,
          type: parsed.type,
          description: parsed.description || "",
          status:
            parsed.status && REPORT_STATUSES.includes(parsed.status)
              ? parsed.status
              : "COMPLETED",
          format:
            parsed.format && REPORT_FORMATS.includes(parsed.format)
              ? parsed.format
              : "PDF",
          classification:
            parsed.classification && REPORT_CLASSIFICATIONS.includes(parsed.classification)
              ? parsed.classification
              : "LAW_ENFORCEMENT_SENSITIVE",
          scope: parsed.scope || "CASE",
          relatedRecordId: parsed.relatedRecordId ?? null,
          relatedRecordLabel: parsed.relatedRecordLabel ?? null,
          relatedCaseNumber: parsed.relatedCaseNumber ?? fallback.caseNumber ?? null,
          storageKey: parsed.storageKey ?? null,
          fileSize: typeof parsed.fileSize === "number" ? parsed.fileSize : null,
          sha256Hash: parsed.sha256Hash ?? null,
          dateRange: {
            from: parsed.dateRange?.from ?? null,
            to: parsed.dateRange?.to ?? null,
          },
          includedSections: Array.isArray(parsed.includedSections)
            ? parsed.includedSections.filter((s): s is ReportSectionId =>
                (REPORT_SECTIONS as readonly string[]).includes(s)
              )
            : ["executive_summary"],
          sectionCounts:
            parsed.sectionCounts && typeof parsed.sectionCounts === "object"
              ? parsed.sectionCounts
              : {},
          notes: typeof parsed.notes === "string" ? parsed.notes : "",
          isAiGenerated: Boolean(parsed.isAiGenerated),
          completedAt: parsed.completedAt ?? fallback.createdAt.toISOString(),
          exportedAt: parsed.exportedAt ?? null,
          exportCount: typeof parsed.exportCount === "number" ? parsed.exportCount : 0,
          archivedAt: parsed.archivedAt ?? null,
          errorMessage: parsed.errorMessage ?? null,
          sections: Array.isArray(parsed.sections) ? parsed.sections : [],
        };
      }
    } catch {
      // Fall through to legacy text wrapper
    }
  }

  return {
    schemaVersion: 1,
    reportNumber: deriveFallbackReportNumber(fallback.id, fallback.createdAt),
    version: 1,
    parentReportId: null,
    previousVersionId: null,
    sourceDataTimestamp: fallback.createdAt.toISOString(),
    idempotencyKey: null,
    type: "CASE_REPORT",
    description: rawContent.slice(0, 180),
    status: "COMPLETED",
    format: "PDF",
    classification: "LAW_ENFORCEMENT_SENSITIVE",
    scope: "CASE",
    relatedRecordId: null,
    relatedRecordLabel: fallback.caseNumber ?? null,
    relatedCaseNumber: fallback.caseNumber ?? null,
    storageKey: null,
    fileSize: null,
    sha256Hash: null,
    dateRange: { from: null, to: null },
    includedSections: ["executive_summary"],
    sectionCounts: {},
    notes: "",
    isAiGenerated: false,
    completedAt: fallback.createdAt.toISOString(),
    exportedAt: null,
    exportCount: 0,
    archivedAt: null,
    errorMessage: null,
    sections: [
      {
        id: "executive_summary",
        title: "Report Content",
        sourceKind: "verified_record",
        summary: rawContent || fallback.title,
      },
    ],
  };
}

export function deriveFallbackReportNumber(id: string, createdAt: Date): string {
  const year = createdAt.getUTCFullYear();
  const suffix = id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase();
  return `RPT-${year}-${suffix}`;
}

export function formatReportFilename(
  reportNumber: string,
  type: ForensicReportType,
  format: ForensicReportFormat,
  version?: number
): string {
  const safeNum = reportNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeType = REPORT_TYPE_LABEL[type].replace(/[^a-zA-Z0-9]+/g, "-");
  const vSuffix = version && version > 1 ? `_v${version}` : "";
  return `Forensix_${safeNum}${vSuffix}_${safeType}.${format.toLowerCase()}`;
}

export function buildPaginationPages(
  currentPage: number,
  totalPages: number
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: Math.max(1, totalPages) }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [];
  if (currentPage <= 4) {
    pages.push(1, 2, 3, 4, 5, "ellipsis", totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(
      1,
      "ellipsis",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages
    );
  } else {
    pages.push(
      1,
      "ellipsis",
      currentPage - 1,
      currentPage,
      currentPage + 1,
      "ellipsis",
      totalPages
    );
  }
  return pages;
}

export function formatReportTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return (
    d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }) +
    " " +
    d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
  );
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
