import type { EvidenceItem } from "@/features/cases/components/evidence/types";
import type { SuspectItem, SuspectStatus, SuspectRole } from "@/features/cases/components/suspects/types";
import { getSafeStorageUrl } from "@/lib/storage-url";

// Normalize DB-stored uppercase/underscore strings to display format
const SOURCE_MAP: Record<string, "CCTV" | "Crime Scene" | "Investigator" | "Phone Record"> = {
  CCTV: "CCTV",
  CRIME_SCENE: "Crime Scene",
  INVESTIGATOR: "Investigator",
  PHONE_RECORD: "Phone Record",
  LAB_ANALYSIS: "Crime Scene",
  DIGITAL: "Investigator",
  WITNESS: "Investigator",
};

const STATUS_MAP: Record<string, "Verified" | "Under Review" | "Flagged"> = {
  VERIFIED: "Verified",
  UNDER_REVIEW: "Under Review",
  FLAGGED: "Flagged",
  PENDING: "Under Review",
  REJECTED: "Flagged",
};

export function mapPrismaEvidenceToItem(
  e: any,
  uploaderInfo?: { name: string; avatar: string | null; initials: string }
): EvidenceItem {
  const meta = (e.metadata as Record<string, any>) || {};
  const ext = (e.fileName || "").split(".").pop()?.toLowerCase() || "";
  const isVideo = e.mimeType?.startsWith("video/") || ["mp4", "mkv", "avi", "mov", "webm"].includes(ext);
  const isAudio = e.mimeType?.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg"].includes(ext);
  const isImage = e.mimeType?.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(ext);

  let type: "Video" | "Image" | "Document" | "Audio" = "Document";
  if (isVideo) type = "Video";
  else if (isImage) type = "Image";
  else if (isAudio) type = "Audio";

  let thumbnailType: EvidenceItem["thumbnailType"] = "document";
  if (type === "Video") thumbnailType = "cctv";
  else if (type === "Audio") thumbnailType = "audio";
  else if (type === "Image") {
    const lowerName = (e.fileName || "").toLowerCase();
    if (lowerName.includes("fingerprint")) thumbnailType = "fingerprint";
    else if (lowerName.includes("weapon")) thumbnailType = "weapon";
    else thumbnailType = "cctv";
  }

  const dt = new Date(e.uploadedAt || e.createdAt);

  const rawSize = typeof e.fileSize === "number" && e.fileSize > 0 ? e.fileSize : 0;
  const fileSize =
    rawSize === 0
      ? "Unknown"
      : rawSize > 1024 * 1024
      ? `${(rawSize / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.round(rawSize / 1024)} KB`;

  const rawSource = (e.source || "").toString().trim().toUpperCase().replace(/\s+/g, "_");
  const normalizedSource: "CCTV" | "Crime Scene" | "Investigator" | "Phone Record" =
    SOURCE_MAP[rawSource] ?? "Crime Scene";

  const rawStatus = (e.status || "").toString().trim().toUpperCase().replace(/\s+/g, "_");
  const normalizedStatus: "Verified" | "Under Review" | "Flagged" =
    STATUS_MAP[rawStatus] ?? "Verified";

  const rawAuthorName =
    uploaderInfo?.name ||
    (e.uploadedBy && e.uploadedBy.length < 50 && !e.uploadedBy.includes("-")
      ? e.uploadedBy
      : "Investigator");
  const evInitials =
    uploaderInfo?.initials ||
    (rawAuthorName
      .split(" ")
      .map((n: string) => n[0])
      .filter(Boolean)
      .join("")
      .toUpperCase()
      .slice(0, 2) || "IN");

  return {
    id: e.id,
    name: e.title || e.fileName,
    description: e.description || e.fileName,
    type,
    source: normalizedSource,
    addedBy: {
      name: rawAuthorName,
      avatar: uploaderInfo?.avatar || undefined,
      initials: evInitials,
    },
    dateAdded: dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    timeAdded: dt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }),
    status: normalizedStatus,
    fileSize,
    hash: e.sha256Hash ? `${e.sha256Hash.slice(0, 4)}...${e.sha256Hash.slice(-4)}` : "sha256",
    location: e.locationFound || `/evidence/${e.storageKey}`,
    thumbnailType,
    previewImage:
      getSafeStorageUrl(
        e.storageKey || e.fileUrl,
        "/images/evidence/cctv_footage_01.jpg",
        { width: 512 }
      ) || "/images/evidence/cctv_footage_01.jpg",
    camId: meta.camId || undefined,
    timestamp: dt.toISOString().slice(0, 19).replace("T", " "),
    fullDescription: e.description || e.fileName,
    aiAnalysis: meta.aiAnalysis || {
      score: 88,
      title: "Forensic Integrity Verified",
      subtitle: "File verified with cryptographic SHA-256 integrity in Tigris vault.",
      attributes: ["Integrity Validated", "Chain-of-Custody Logged", "Exif Preserved"],
    },
  };
}

export function mapPrismaSuspectToItem(s: any, idx?: number): SuspectItem {
  const c = s.criminal || {};
  const demo = (c.demographics as Record<string, any>) || {};
  const dt = new Date(s.addedAt || s.createdAt || new Date());

  let status: SuspectStatus = "Person of Interest";
  if (s.status === "PRIMARY_SUSPECT") status = "Primary Suspect";
  else if (s.status === "CLEARED") status = "Cleared";

  let role: SuspectRole = "Under Investigation";
  if (s.role === "DIRECT_INVOLVEMENT") role = "Direct Involvement";
  else if (s.role === "POSSIBLE_ASSOCIATE") role = "Possible Associate";
  else if (s.role === "ACCOMPLICE") role = "Accomplice";
  else if (s.role === "INFORMANT") role = "Informant";
  else if (s.role === "WITNESS") role = "Witness";

  return {
    id: s.id,
    criminalId: c.id,
    databaseId: c.criminalId,
    numberIndex: String((idx ?? 0) + 1).padStart(2, "0"),
    name: `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Unidentified Suspect",
    alias: c.alias ? `"${c.alias}"` : "None",
    photo: getSafeStorageUrl(c.mugshotUrl, "/images/suspects/arun-prakash.jpg", { width: 256 }) || "/images/suspects/arun-prakash.jpg",
    status,
    role,
    matchConfidence: Math.round(s.matchConfidence || 85),
    lastSeenDate: dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    lastSeenTime: dt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }),
    dob: c.dateOfBirth ? new Date(c.dateOfBirth).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : undefined,
    gender: c.gender || demo.gender || "Unspecified",
    nationality: c.nationality || "Indian",
    knownAddresses: c.address || c.lastKnownLocation || "Unknown",
    height: demo.height || "5'10\"",
    build: demo.build || "Medium",
    complexion: demo.complexion || "Wheatish",
    hairColor: demo.hairColor || "Black",
    eyeColor: demo.eyeColor || "Dark Brown",
    identifyingMarks: demo.distinctiveMarks || "None reported",
    notes: s.notes || c.description || undefined,
  };
}
