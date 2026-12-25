import "server-only";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { revalidatePath, revalidateTag } from "next/cache";
import { prisma, withDbRetry } from "@/lib/prisma";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { broadcastForensicEvent } from "@/lib/forensic-events";
import {
  classifyEvidenceCategory,
  type EvidenceCaseOption,
  type EvidenceCategoryCounts,
  type EvidenceCategoryTab,
  type EvidenceDetailItem,
  type EvidenceListResponse,
  type EvidenceRecordItem,
  type EvidenceSortKey,
  type EvidenceUploaderOption,
} from "./types";

export interface EvidenceActor {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface ListEvidenceParams {
  q?: string;
  category?: EvidenceCategoryTab;
  caseId?: string;
  status?: string;
  source?: string;
  uploadedBy?: string;
  tag?: string;
  from?: string;
  to?: string;
  sort?: EvidenceSortKey;
  page?: number;
  pageSize?: number;
}

type RawEvidenceRow = {
  id: string;
  caseId: string;
  criminalId: string | null;
  title: string | null;
  description: string | null;
  category: string | null;
  source: string | null;
  status: string | null;
  locationFound: string | null;
  fileName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  sha256Hash: string;
  fileUrl: string | null;
  metadata: unknown;
  uploadedBy: string;
  uploadedAt: Date;
  updatedAt: Date;
  case: { id: string; caseNumber: string; title: string };
  criminal: { id: string; criminalId: string; firstName: string; lastName: string } | null;
};

const EVIDENCE_SELECT = {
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
  updatedAt: true,
  case: { select: { id: true, caseNumber: true, title: true } },
  criminal: { select: { id: true, criminalId: true, firstName: true, lastName: true } },
} as const;

function parseMeta(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function toRecordItem(
  row: RawEvidenceRow,
  userMap: Map<string, { name: string; role: string }>,
  actor: EvidenceActor
): EvidenceRecordItem {
  const meta = parseMeta(row.metadata);
  const category = classifyEvidenceCategory(row.mimeType, row.fileName, row.category);
  const uploader = userMap.get(row.uploadedBy);
  const ext = (row.fileName.includes(".") ? row.fileName.split(".").pop() : "") || "";
  const tags = Array.isArray(meta.tags)
    ? meta.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
    : [];

  const roleUpper = actor.role.toUpperCase();
  const isOwner = row.uploadedBy === actor.id;
  const isAdmin = roleUpper === "ADMIN";
  const isInvestigator = roleUpper === "INVESTIGATOR";
  const shortId = `EV-${row.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;

  const thumbnailUrl =
    category === "IMAGE"
      ? getSafeStorageUrl(row.storageKey || row.fileUrl, null, { width: 512 })
      : null;

  const previewUrl =
    category === "IMAGE"
      ? getSafeStorageUrl(row.storageKey || row.fileUrl, null, { width: 1024 })
      : `/api/storage?key=${encodeURIComponent(row.storageKey)}`;

  return {
    id: row.id,
    shortId,
    title: row.title?.trim() || row.fileName,
    description: row.description?.trim() || "",
    fileName: row.fileName,
    fileExt: ext.toUpperCase() || "FILE",
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    category,
    rawCategory: (row.category || category).toUpperCase(),
    source: (row.source || "CRIME_SCENE").toUpperCase(),
    status: (row.status || "PENDING").toUpperCase(),
    locationFound: row.locationFound,
    sha256Hash: row.sha256Hash,
    storageKey: row.storageKey,
    thumbnailUrl,
    previewUrl,
    downloadUrl: `/api/evidence/${encodeURIComponent(row.id)}/download`,
    caseId: row.caseId,
    caseNumber: row.case.caseNumber,
    caseTitle: row.case.title,
    criminalId: row.criminal?.id ?? null,
    criminalCode: row.criminal?.criminalId ?? null,
    criminalName: row.criminal
      ? `${row.criminal.firstName} ${row.criminal.lastName}`.trim()
      : null,
    uploadedById: row.uploadedBy,
    uploadedByName:
      uploader?.name ||
      (row.uploadedBy && row.uploadedBy.length < 40 && !row.uploadedBy.includes("-")
        ? row.uploadedBy
        : "Investigator"),
    uploadedByRole: uploader?.role || "INVESTIGATOR",
    uploadedAt: row.uploadedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    tags,
    dimensions: typeof meta.dimensions === "string" ? meta.dimensions : null,
    durationSec: typeof meta.durationSec === "number" ? meta.durationSec : null,
    pageCount: typeof meta.pageCount === "number" ? meta.pageCount : null,
    confidentiality: typeof meta.confidentiality === "string" ? meta.confidentiality : null,
    collectedAt: typeof meta.collectedAt === "string" ? meta.collectedAt : null,
    collectedBy: typeof meta.collectedBy === "string" ? meta.collectedBy : null,
    verifiedBy: typeof meta.verifiedBy === "string" ? meta.verifiedBy : null,
    verifiedAt: typeof meta.verifiedAt === "string" ? meta.verifiedAt : null,
    canEdit: isAdmin || isOwner || isInvestigator,
    canVerify: isAdmin || isInvestigator,
    canDelete: isAdmin || isOwner,
  };
}

/**
 * Loads live paginated, server-filtered, stably-sorted evidence from Neon PostgreSQL.
 * Category tab counts reflect active search/filters independently of the selected category.
 */
export async function listEvidence(
  actor: EvidenceActor,
  params: ListEvidenceParams = {}
): Promise<EvidenceListResponse> {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(48, Math.max(4, params.pageSize || 12));

  // Build reusable Prisma WHERE clause for non-category filters (drives both list & counts)
  const andConditions: Array<Record<string, unknown>> = [];

  if (params.caseId && params.caseId !== "ALL") {
    andConditions.push({
      OR: [
        { caseId: params.caseId },
        { case: { caseNumber: { equals: params.caseId, mode: "insensitive" } } },
      ],
    });
  }
  if (params.status && params.status !== "ALL") {
    andConditions.push({ status: params.status.toUpperCase() });
  }
  if (params.source && params.source !== "ALL") {
    andConditions.push({ source: params.source.toUpperCase() });
  }
  if (params.uploadedBy && params.uploadedBy !== "ALL") {
    andConditions.push({ uploadedBy: params.uploadedBy });
  }
  if (params.from || params.to) {
    const dtFilter: { gte?: Date; lte?: Date } = {};
    if (params.from) {
      const start = new Date(`${params.from.slice(0, 10)}T00:00:00.000Z`);
      if (!Number.isNaN(start.getTime())) dtFilter.gte = start;
    }
    if (params.to) {
      const end = new Date(`${params.to.slice(0, 10)}T23:59:59.999Z`);
      if (!Number.isNaN(end.getTime())) dtFilter.lte = end;
    }
    if (dtFilter.gte || dtFilter.lte) andConditions.push({ uploadedAt: dtFilter });
  }

  const baseWhere = andConditions.length > 0 ? { AND: andConditions } : undefined;

  const [rows, users] = await withDbRetry(() =>
    Promise.all([
      prisma.evidence.findMany({
        where: baseWhere as never,
        select: EVIDENCE_SELECT,
        orderBy: [{ uploadedAt: "desc" }, { id: "asc" }],
        take: 1000,
      }),
      prisma.user.findMany({
        select: { id: true, name: true, role: true },
      }),
    ])
  );

  const userMap = new Map(users.map((u) => [u.id, { name: u.name, role: u.role }]));
  let scopedItems = rows.map((r) => toRecordItem(r, userMap, actor));

  // Collect available tags from the accessible dataset
  const tagSet = new Set<string>();
  for (const item of scopedItems) {
    for (const tag of item.tags) tagSet.add(tag);
  }

  // Apply text search & tag filter before computing category counts (so tab counts match active search/filters!)
  const q = params.q?.trim().toLowerCase() || "";
  if (q) {
    scopedItems = scopedItems.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.fileName.toLowerCase().includes(q) ||
        i.shortId.toLowerCase().includes(q) ||
        i.id.toLowerCase().includes(q) ||
        i.caseNumber.toLowerCase().includes(q) ||
        i.caseTitle.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.uploadedByName.toLowerCase().includes(q) ||
        i.tags.some((t) => t.toLowerCase().includes(q))
    );
  }
  if (params.tag && params.tag !== "ALL") {
    const target = params.tag.toLowerCase();
    scopedItems = scopedItems.filter((i) =>
      i.tags.some((t) => t.toLowerCase() === target)
    );
  }

  const counts: EvidenceCategoryCounts = {
    ALL: scopedItems.length,
    IMAGE: 0,
    VIDEO: 0,
    DOCUMENT: 0,
    AUDIO: 0,
    OTHER: 0,
  };
  for (const item of scopedItems) {
    counts[item.category] += 1;
  }

  const category = params.category && params.category !== "ALL" ? params.category : null;
  let filtered = category
    ? scopedItems.filter((i) => i.category === category)
    : scopedItems;

  // Deterministic tie-break sorting (prevents jitter/duplicates across live updates)
  const sortKey = params.sort || "newest";
  filtered = [...filtered].sort((a, b) => {
    let diff = 0;
    switch (sortKey) {
      case "oldest":
        diff = new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime();
        break;
      case "name_asc":
        diff = a.title.localeCompare(b.title);
        break;
      case "name_desc":
        diff = b.title.localeCompare(a.title);
        break;
      case "size_desc":
        diff = b.fileSize - a.fileSize;
        break;
      case "updated":
        diff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        break;
      case "newest":
      default:
        diff = new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
        break;
    }
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const totalCount = filtered.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    totalCount,
    page: safePage,
    pageSize,
    pageCount,
    counts,
    availableTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
  };
}

export async function getEvidenceFilterOptions(): Promise<{
  cases: EvidenceCaseOption[];
  uploaders: EvidenceUploaderOption[];
}> {
  const [cases, uploaders] = await withDbRetry(() =>
    Promise.all([
      prisma.case.findMany({
        select: { id: true, caseNumber: true, title: true },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
      prisma.user.findMany({
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
    ])
  );
  return { cases, uploaders };
}

export async function getEvidenceDetail(
  evidenceId: string,
  actor: EvidenceActor
): Promise<EvidenceDetailItem | null> {
  const [row, users, logs] = await withDbRetry(() =>
    Promise.all([
      prisma.evidence.findUnique({
        where: { id: evidenceId },
        select: EVIDENCE_SELECT,
      }),
      prisma.user.findMany({
        select: { id: true, name: true, role: true },
      }),
      prisma.auditLog.findMany({
        where: { entityType: "Evidence", entityId: evidenceId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          details: true,
          createdAt: true,
          user: { select: { name: true } },
        },
        take: 50,
      }),
    ])
  );
  if (!row) return null;

  const userMap = new Map(users.map((u) => [u.id, { name: u.name, role: u.role }]));
  const base = toRecordItem(row, userMap, actor);

  const custodyTimeline = logs.map((l) => {
    const det = parseMeta(l.details);
    const detailText =
      (typeof det.note === "string" && det.note) ||
      (typeof det.previousStatus === "string" && typeof det.status === "string"
        ? `Status: ${det.previousStatus} → ${det.status}`
        : typeof det.status === "string"
        ? `Status updated to ${det.status}`
        : typeof det.fileName === "string"
        ? `File: ${det.fileName}`
        : typeof det.caseNumber === "string"
        ? `Case ${det.caseNumber}`
        : l.action.replaceAll("_", " ").toLowerCase());
    return {
      id: l.id,
      action: l.action.replaceAll("_", " "),
      actorName: l.user?.name || "System",
      details: detailText,
      createdAt: l.createdAt.toISOString(),
    };
  });

  return { ...base, custodyTimeline };
}

export async function updateEvidenceRecord(
  evidenceId: string,
  updates: {
    title?: string;
    description?: string;
    source?: string;
    status?: string;
    tags?: string[];
    caseId?: string;
    locationFound?: string;
  },
  actor: EvidenceActor
): Promise<{ status: number; error?: string; item?: EvidenceDetailItem }> {
  const existing = await prisma.evidence.findUnique({
    where: { id: evidenceId },
    select: {
      id: true,
      caseId: true,
      criminalId: true,
      metadata: true,
      uploadedBy: true,
      status: true,
      title: true,
      case: { select: { caseNumber: true } },
    },
  });
  if (!existing) return { status: 404, error: "Evidence record not found." };

  const roleUpper = actor.role.toUpperCase();
  const isAdmin = roleUpper === "ADMIN";
  const isInvestigator = roleUpper === "INVESTIGATOR";
  const isOwner = existing.uploadedBy === actor.id;

  if (!isAdmin && !isInvestigator && !isOwner) {
    return {
      status: 403,
      error: "Forbidden: You do not have permission to edit this evidence record.",
    };
  }

  // Enforce verification authorization: OFFICERS cannot self-verify or reject evidence
  const statusChanging =
    updates.status !== undefined && updates.status !== existing.status;
  if (
    statusChanging &&
    (updates.status === "VERIFIED" || updates.status === "REJECTED") &&
    !isAdmin &&
    !isInvestigator
  ) {
    return {
      status: 403,
      error: "Forbidden: Only Investigators or Administrators can verify or reject evidence.",
    };
  }

  const prevMeta = parseMeta(existing.metadata);
  const nextMeta: Record<string, unknown> = { ...prevMeta };
  let sanitizedTags: string[] | undefined;

  if (updates.tags !== undefined) {
    sanitizedTags = Array.from(
      new Set(
        updates.tags
          .map((t) => t.trim())
          .filter((t) => t.length > 0 && t.length <= 32)
      )
    ).slice(0, 16);
    nextMeta.tags = sanitizedTags;
  }

  if (statusChanging && updates.status === "VERIFIED") {
    nextMeta.verifiedBy = actor.name;
    nextMeta.verifiedAt = new Date().toISOString();
  }

  let nextCaseId = existing.caseId;
  let nextCaseNumber = existing.case.caseNumber;
  if (updates.caseId && updates.caseId !== existing.caseId) {
    const validCase = await prisma.case.findFirst({
      where: { OR: [{ id: updates.caseId }, { caseNumber: updates.caseId }] },
      select: { id: true, caseNumber: true },
    });
    if (!validCase) return { status: 404, error: "Target case not found." };
    nextCaseId = validCase.id;
    nextCaseNumber = validCase.caseNumber;
  }

  await prisma.evidence.update({
    where: { id: evidenceId },
    data: {
      ...(updates.title !== undefined ? { title: updates.title.trim() } : {}),
      ...(updates.description !== undefined
        ? { description: updates.description.trim() || null }
        : {}),
      ...(updates.source !== undefined ? { source: updates.source } : {}),
      ...(updates.status !== undefined ? { status: updates.status } : {}),
      ...(updates.locationFound !== undefined
        ? { locationFound: updates.locationFound.trim() || null }
        : {}),
      caseId: nextCaseId,
      metadata: nextMeta as object,
    },
  });

  await prisma.auditLog
    .create({
      data: {
        action: statusChanging
          ? updates.status === "ARCHIVED"
            ? "EVIDENCE_ARCHIVED"
            : "EVIDENCE_STATUS_UPDATED"
          : updates.caseId && updates.caseId !== existing.caseId
          ? "EVIDENCE_MOVED_CASE"
          : "EVIDENCE_UPDATED",
        entityType: "Evidence",
        entityId: evidenceId,
        userId: actor.id,
        details: {
          caseId: nextCaseId,
          caseNumber: nextCaseNumber,
          ...(statusChanging
            ? { previousStatus: existing.status || "PENDING", status: updates.status }
            : {}),
          ...(sanitizedTags ? { tags: sanitizedTags } : {}),
          ...(updates.title ? { title: updates.title.trim() } : {}),
        },
      },
    })
    .catch(() => {});

  revalidateTag(CACHE_TAGS.CASES, { expire: 0 });
  revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
  revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
  revalidatePath("/dashboard/evidence");
  revalidatePath("/dashboard/cases");
  revalidatePath(`/dashboard/cases/${existing.caseId}`);
  revalidatePath(`/case-details/${existing.case.caseNumber}`);
  if (nextCaseId !== existing.caseId) {
    revalidatePath(`/dashboard/cases/${nextCaseId}`);
    revalidatePath(`/case-details/${nextCaseNumber}`);
  }
  if (existing.criminalId) {
    revalidatePath(`/dashboard/criminals/${existing.criminalId}`);
  }

  broadcastForensicEvent({
    type: "EVIDENCE_UPDATED",
    data: {
      caseId: nextCaseId,
      evidenceId,
      action: statusChanging ? "status_updated" : "updated",
    },
    timestamp: Date.now(),
  });

  const detail = await getEvidenceDetail(evidenceId, actor);
  return { status: 200, item: detail ?? undefined };
}

export async function deleteEvidenceRecord(
  evidenceId: string,
  actor: EvidenceActor
): Promise<{ status: number; error?: string }> {
  const existing = await prisma.evidence.findUnique({
    where: { id: evidenceId },
    include: { case: { select: { id: true, caseNumber: true } } },
  });
  if (!existing) return { status: 404, error: "Evidence record not found." };

  const isAdmin = actor.role.toUpperCase() === "ADMIN";
  const isOwner = existing.uploadedBy === actor.id;
  if (!isAdmin && !isOwner) {
    return {
      status: 403,
      error: "Forbidden: Only the uploader or an administrator may delete this evidence.",
    };
  }

  try {
    await tigris.send(
      new DeleteObjectCommand({
        Bucket: TIGRIS_BUCKET,
        Key: existing.storageKey,
      })
    );
  } catch (err) {
    console.warn("[Evidence Delete] Tigris delete warning:", err);
  }

  await prisma.evidence.delete({ where: { id: evidenceId } });

  await prisma.auditLog
    .create({
      data: {
        action: "EVIDENCE_DELETED",
        entityType: "Evidence",
        entityId: evidenceId,
        userId: actor.id,
        details: {
          caseId: existing.caseId,
          caseNumber: existing.case.caseNumber,
          fileName: existing.fileName,
          sha256Hash: existing.sha256Hash,
        },
      },
    })
    .catch(() => {});

  revalidateTag(CACHE_TAGS.CASES, { expire: 0 });
  revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
  revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
  revalidatePath("/dashboard/evidence");
  revalidatePath("/dashboard/cases");
  revalidatePath(`/dashboard/cases/${existing.caseId}`);
  revalidatePath(`/case-details/${existing.case.caseNumber}`);
  if (existing.criminalId) {
    revalidatePath(`/dashboard/criminals/${existing.criminalId}`);
  }

  broadcastForensicEvent({
    type: "EVIDENCE_UPDATED",
    data: { caseId: existing.caseId, evidenceId, action: "deleted" },
    timestamp: Date.now(),
  });

  return { status: 200 };
}
