export const EVIDENCE_CATEGORIES = [
  "ALL",
  "IMAGE",
  "VIDEO",
  "DOCUMENT",
  "AUDIO",
  "OTHER",
] as const;
export type EvidenceCategoryTab = (typeof EVIDENCE_CATEGORIES)[number];

export const EVIDENCE_CATEGORY_LABELS: Record<EvidenceCategoryTab, string> = {
  ALL: "All Evidence",
  IMAGE: "Images",
  VIDEO: "Videos",
  DOCUMENT: "Documents",
  AUDIO: "Audio",
  OTHER: "Other",
};

export const EVIDENCE_STATUSES = [
  "PENDING",
  "UNDER_REVIEW",
  "VERIFIED",
  "FLAGGED",
  "REJECTED",
  "ARCHIVED",
] as const;
export type EvidenceStatusKey = (typeof EVIDENCE_STATUSES)[number];

export const EVIDENCE_STATUS_LABELS: Record<string, string> = {
  VERIFIED: "Verified",
  UNDER_REVIEW: "Under Review",
  PENDING: "Pending",
  FLAGGED: "Flagged",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
};

export const EVIDENCE_STATUS_TEXT_CLASS: Record<string, string> = {
  VERIFIED: "text-emerald-400",
  UNDER_REVIEW: "text-[#a594fd]",
  PENDING: "text-amber-400",
  FLAGGED: "text-rose-400",
  REJECTED: "text-rose-400",
  ARCHIVED: "text-zinc-400",
};

export const EVIDENCE_TYPE_TEXT_CLASS: Record<Exclude<EvidenceCategoryTab, "ALL">, string> = {
  IMAGE: "text-[#a594fd]",
  VIDEO: "text-blue-400",
  DOCUMENT: "text-amber-400",
  AUDIO: "text-emerald-400",
  OTHER: "text-zinc-400",
};

export const EVIDENCE_SOURCES = [
  "CRIME_SCENE",
  "CCTV",
  "INVESTIGATOR",
  "PHONE_RECORD",
  "LAB_ANALYSIS",
] as const;
export type EvidenceSourceKey = (typeof EVIDENCE_SOURCES)[number];

export const EVIDENCE_SOURCE_LABELS: Record<string, string> = {
  CRIME_SCENE: "Crime Scene",
  CCTV: "CCTV",
  INVESTIGATOR: "Investigator",
  PHONE_RECORD: "Phone Record",
  LAB_ANALYSIS: "Lab Analysis",
};

export const EVIDENCE_SORT_OPTIONS = [
  { value: "newest", label: "Recently uploaded" },
  { value: "oldest", label: "Oldest first" },
  { value: "name_asc", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
  { value: "size_desc", label: "File size" },
  { value: "updated", label: "Last modified" },
] as const;
export type EvidenceSortKey = (typeof EVIDENCE_SORT_OPTIONS)[number]["value"];

export interface EvidenceCategoryCounts {
  ALL: number;
  IMAGE: number;
  VIDEO: number;
  DOCUMENT: number;
  AUDIO: number;
  OTHER: number;
}

export interface EvidenceRecordItem {
  id: string;
  shortId: string;
  title: string;
  description: string;
  fileName: string;
  fileExt: string;
  mimeType: string;
  fileSize: number;
  category: Exclude<EvidenceCategoryTab, "ALL">;
  rawCategory: string;
  source: string;
  status: string;
  locationFound: string | null;
  sha256Hash: string;
  storageKey: string;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  downloadUrl: string;
  caseId: string;
  caseNumber: string;
  caseTitle: string;
  criminalId: string | null;
  criminalCode: string | null;
  criminalName: string | null;
  uploadedById: string;
  uploadedByName: string;
  uploadedByRole: string;
  uploadedAt: string;
  updatedAt: string;
  tags: string[];
  dimensions: string | null;
  durationSec: number | null;
  pageCount: number | null;
  confidentiality: string | null;
  collectedAt: string | null;
  collectedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  canEdit: boolean;
  canVerify: boolean;
  canDelete: boolean;
}

export interface EvidenceCustodyEvent {
  id: string;
  action: string;
  actorName: string;
  details: string;
  createdAt: string;
}

export interface EvidenceDetailItem extends EvidenceRecordItem {
  custodyTimeline: EvidenceCustodyEvent[];
}

export interface EvidenceCaseOption {
  id: string;
  caseNumber: string;
  title: string;
}

export interface EvidenceUploaderOption {
  id: string;
  name: string;
  role: string;
}

export interface EvidenceListResponse {
  items: EvidenceRecordItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
  counts: EvidenceCategoryCounts;
  availableTags: string[];
}

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "tiff", "tif", "jfif", "heic", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "mkv", "avi", "m4v", "wmv", "flv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "wma"]);
const DOC_EXTS = new Set(["pdf", "doc", "docx", "txt", "csv", "json", "rtf", "xls", "xlsx", "log"]);

export function classifyEvidenceCategory(
  mimeType: string | null | undefined,
  fileName: string | null | undefined,
  rawCategory?: string | null
): Exclude<EvidenceCategoryTab, "ALL"> {
  const mime = (mimeType || "").toLowerCase();
  const ext = (fileName || "").split(".").pop()?.toLowerCase() || "";
  const raw = (rawCategory || "").toUpperCase();

  if (mime.startsWith("image/") || IMAGE_EXTS.has(ext) || raw === "IMAGE") {
    return "IMAGE";
  }
  if (mime.startsWith("video/") || VIDEO_EXTS.has(ext) || raw === "VIDEO") {
    return "VIDEO";
  }
  if (mime.startsWith("audio/") || AUDIO_EXTS.has(ext) || raw === "AUDIO") {
    return "AUDIO";
  }
  if (
    mime === "application/pdf" ||
    mime.startsWith("text/") ||
    mime.includes("word") ||
    mime.includes("spreadsheet") ||
    mime.includes("json") ||
    DOC_EXTS.has(ext) ||
    raw === "DOCUMENT"
  ) {
    return "DOCUMENT";
  }
  return "OTHER";
}

export function formatEvidenceBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? value : value.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatEvidenceTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return (
    d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }) +
    ", " +
    d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
  );
}
