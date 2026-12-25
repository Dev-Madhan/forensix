import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { revalidatePath, revalidateTag } from "next/cache";
import sharp from "sharp";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { persistDerivativesForUpload } from "@/lib/tigris-derivatives";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { broadcastForensicEvent } from "@/lib/forensic-events";
import { detectImageMimeFromBytes } from "@/lib/image-validation";
import {
  getFileCategory,
  tigrisEvidenceValidator,
} from "@/lib/evidence-upload-config";
import { getEvidenceDetail } from "@/features/evidence/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Multipart evidence upload endpoint supporting genuine XHR `upload.onprogress` tracking.
 * - Never auto-marks newly uploaded evidence as VERIFIED (defaults to PENDING).
 * - Detects SHA-256 duplicates within the target case.
 * - Cleans up orphaned Tigris objects if DB registration fails.
 * - Preserves untouched original file bytes.
 */
export async function POST(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      { error: "A valid non-empty file is required." },
      { status: 400 }
    );
  }

  const validationError = tigrisEvidenceValidator(file);
  if (validationError) {
    return NextResponse.json({ error: validationError.message }, { status: 400 });
  }

  const rawCaseId = String(formData.get("caseId") || "").trim();
  const titleInput = String(formData.get("title") || "").trim();
  const description = String(formData.get("description") || "").trim() || null;
  const categoryInput = String(formData.get("category") || "").trim().toUpperCase();
  const source = String(formData.get("source") || "CRIME_SCENE").trim().toUpperCase();
  const locationFound = String(formData.get("locationFound") || "").trim() || null;
  const collectedAt = String(formData.get("collectedAt") || "").trim() || null;
  const collectedBy = String(formData.get("collectedBy") || "").trim() || null;
  const confidentiality = String(formData.get("confidentiality") || "").trim() || null;
  const allowDuplicate =
    request.nextUrl.searchParams.get("allowDuplicate") === "1" ||
    String(formData.get("allowDuplicate") || "") === "1";
  const rawTags = String(formData.get("tags") || "").trim();

  const tags = Array.from(
    new Set(
      rawTags
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.length <= 32)
    )
  ).slice(0, 16);

  if (!rawCaseId) {
    return NextResponse.json(
      { error: "Please select an associated case." },
      { status: 400 }
    );
  }

  const targetCase = await prisma.case.findFirst({
    where: {
      OR: [
        { id: rawCaseId },
        { caseNumber: { equals: rawCaseId, mode: "insensitive" } },
      ],
    },
    select: { id: true, caseNumber: true },
  });
  if (!targetCase) {
    return NextResponse.json(
      { error: "Selected case could not be found." },
      { status: 404 }
    );
  }

  let uploadedStorageKey: string | null = null;

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const sha256Hash = crypto.createHash("sha256").update(buffer).digest("hex");

    // Duplicate detection within target case via cryptographic SHA-256
    if (!allowDuplicate) {
      const existing = await prisma.evidence.findFirst({
        where: { caseId: targetCase.id, sha256Hash },
        select: { id: true, title: true, fileName: true },
      });
      if (existing) {
        return NextResponse.json(
          {
            error: `Identical file already exists in ${targetCase.caseNumber}: "${existing.title || existing.fileName}".`,
            duplicateId: existing.id,
          },
          { status: 409 }
        );
      }
    }

    const mimeType = file.type || "application/octet-stream";
    let dimensions: string | undefined;

    // Magic-byte validation + dimension extraction for image uploads (never modifies bytes)
    if (mimeType.startsWith("image/")) {
      const detected = detectImageMimeFromBytes(buffer);
      try {
        const meta = await sharp(buffer).metadata();
        if (meta.width && meta.height) {
          dimensions = `${meta.width} × ${meta.height}`;
        }
      } catch {
        if (!detected) {
          return NextResponse.json(
            { error: "File content does not match a valid image format." },
            { status: 400 }
          );
        }
      }
    }

    const safeFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
    const evidenceId = crypto.randomUUID();
    const storageKey = `cases/${targetCase.id}/evidence/${evidenceId}/${safeFileName}`;
    const detectedCategory =
      categoryInput && categoryInput !== "AUTO" && categoryInput !== "ALL"
        ? categoryInput
        : getFileCategory(file);

    const putRes = await tigris.send(
      new PutObjectCommand({
        Bucket: TIGRIS_BUCKET,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      })
    );
    uploadedStorageKey = storageKey;

    const fileUrl = `https://fly.storage.tigris.dev/${TIGRIS_BUCKET}/${storageKey}`;
    const metadata: Record<string, unknown> = {};
    if (tags.length > 0) metadata.tags = tags;
    if (dimensions) metadata.dimensions = dimensions;
    if (collectedAt) metadata.collectedAt = collectedAt;
    if (collectedBy) metadata.collectedBy = collectedBy;
    if (confidentiality) metadata.confidentiality = confidentiality;

    // Always start newly uploaded evidence in PENDING until authorized review
    await prisma.evidence.create({
      data: {
        id: evidenceId,
        caseId: targetCase.id,
        title: titleInput || file.name,
        description,
        category: detectedCategory,
        source,
        status: "PENDING",
        locationFound,
        fileName: file.name,
        storageKey,
        mimeType,
        fileSize: file.size,
        sha256Hash,
        fileUrl,
        metadata: Object.keys(metadata).length > 0 ? (metadata as object) : undefined,
        uploadedBy: session.user.id,
      },
      select: { id: true },
    });

    // Clear rollback marker only once DB record commits successfully
    uploadedStorageKey = null;

    // Non-blocking persistent WebP preview derivatives (original file stays untouched)
    void persistDerivativesForUpload({
      sourceKey: storageKey,
      sourceBuffer: buffer,
      mimeType,
      versionHint: putRes.ETag,
    });

    await prisma.auditLog
      .create({
        data: {
          action: "EVIDENCE_UPLOADED",
          entityType: "Evidence",
          entityId: evidenceId,
          userId: session.user.id,
          details: {
            caseId: targetCase.id,
            caseNumber: targetCase.caseNumber,
            fileName: file.name,
            title: titleInput || file.name,
            category: detectedCategory,
            status: "PENDING",
            sha256Hash,
          },
        },
      })
      .catch(() => {});

    revalidateTag(CACHE_TAGS.CASES, { expire: 0 });
    revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
    revalidateTag(CACHE_TAGS.REPORTS, { expire: 0 });
    revalidatePath("/dashboard/evidence");
    revalidatePath("/dashboard/cases");
    revalidatePath(`/dashboard/cases/${targetCase.id}`);
    revalidatePath(`/case-details/${targetCase.caseNumber}`);

    broadcastForensicEvent({
      type: "EVIDENCE_UPDATED",
      data: { caseId: targetCase.id, evidenceId, action: "uploaded" },
      timestamp: Date.now(),
    });

    const item = await getEvidenceDetail(evidenceId, {
      id: session.user.id,
      name: session.user.name || "Investigator",
      email: session.user.email || "officer@forensix.gov",
      role: (session.user as { role?: string }).role || "INVESTIGATOR",
    });

    return NextResponse.json(
      { success: true, item },
      { status: 201, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    // Prevent orphaned storage objects if DB registration failed
    if (uploadedStorageKey) {
      await tigris
        .send(new DeleteObjectCommand({ Bucket: TIGRIS_BUCKET, Key: uploadedStorageKey }))
        .catch(() => {});
    }
    console.error("[Evidence Upload API] failed:", err);
    return NextResponse.json(
      { error: "Unable to upload evidence. Please try again." },
      { status: 500 }
    );
  }
}
