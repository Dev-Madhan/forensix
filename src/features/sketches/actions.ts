"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath, revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { getServerSession } from "@/lib/session";
import { searchSuspectsByVector, executeNeonQuery, FormattedSuspectCandidate } from "@/lib/neon-pgvector";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { persistDerivativesForUpload } from "@/lib/tigris-derivatives";
import { decodeAndValidateDataUri } from "@/lib/image-validation";
import { extractTigrisStorageKey } from "@/lib/storage-url";
import { PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import crypto from "crypto";
import { broadcastForensicEvent } from "@/lib/forensic-events";

export interface StudioCaseOption {
  id: string;
  caseNumber: string;
  title: string;
  witnesses: Array<{ id: string; name: string; statement?: string | null }>;
}

export interface StudioCriminalOption {
  id: string;
  criminalId: string;
  firstName: string;
  lastName: string;
  alias?: string | null;
  mugshotUrl?: string | null;
  status: string;
}

export async function getStudioInitialData(targetCaseIdentifier?: string): Promise<{
  cases: StudioCaseOption[];
  criminals: StudioCriminalOption[];
}> {
  try {
    let cases = await prisma.case.findMany({
      take: 30,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        caseNumber: true,
        title: true,
        witnesses: {
          select: { id: true, name: true, statement: true },
        },
      },
    });

    // If a targetCaseIdentifier was requested, ensure it's loaded and positioned at index 0
    if (targetCaseIdentifier) {
      const targetMatchIndex = cases.findIndex(
        (c) => c.id === targetCaseIdentifier || c.caseNumber.toLowerCase() === targetCaseIdentifier.toLowerCase()
      );

      if (targetMatchIndex > 0) {
        const [target] = cases.splice(targetMatchIndex, 1);
        cases.unshift(target);
      } else if (targetMatchIndex === -1) {
        const directMatch = await prisma.case.findFirst({
          where: {
            OR: [
              { id: targetCaseIdentifier },
              { caseNumber: targetCaseIdentifier },
            ],
          },
          select: {
            id: true,
            caseNumber: true,
            title: true,
            witnesses: {
              select: { id: true, name: true, statement: true },
            },
          },
        });
        if (directMatch) {
          cases.unshift(directMatch);
        }
      }
    }

    // If no case exists yet, create a default demonstrative case
    if (cases.length === 0) {
      let defaultUser = await prisma.user.findFirst();
      if (!defaultUser) {
        defaultUser = await prisma.user.create({
          data: {
            name: "Chief Investigator",
            email: "investigator@forensix.local",
            role: "INVESTIGATOR",
          },
        });
      }

      const newCase = await prisma.case.create({
        data: {
          caseNumber: "FX-2026-001",
          title: "Operation Apex: Downtown Transit Incident",
          description: "Investigation of unidentified suspect in high-priority downtown corridor incident.",
          status: "UNDER_INVESTIGATION",
          priority: "HIGH",
          assignedToId: defaultUser.id,
          // No hardcoded mock witness - clean initial state for authentic enrollment
        },
        select: {
          id: true,
          caseNumber: true,
          title: true,
          witnesses: {
            select: { id: true, name: true, statement: true },
          },
        },
      });
      cases = [newCase];
    }

    let criminals = await prisma.criminal.findMany({
      take: 25,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        criminalId: true,
        firstName: true,
        lastName: true,
        alias: true,
        mugshotUrl: true,
        status: true,
      },
    });

    // Seed default known suspect catalog if empty
    if (criminals.length === 0) {
      await prisma.criminal.createMany({
        data: [
          {
            criminalId: "crim-arun-prakash-01",
            firstName: "Arun",
            lastName: "Prakash",
            alias: "The Shadow",
            gender: "Male",
            nationality: "Indian",
            mugshotUrl: "/images/suspects/arun-prakash.jpg",
            description: "Suspect associated with commercial burglary and surveillance evasion.",
            status: "WANTED",
          },
          {
            criminalId: "crim-karthik-selvan-02",
            firstName: "Karthik",
            lastName: "Selvan",
            alias: "Viper",
            gender: "Male",
            nationality: "Indian",
            mugshotUrl: "/images/suspects/karthik-selvan.jpg",
            description: "Identified in transit hub CCTV recordings; violent offender warning.",
            status: "ACTIVE",
          },
        ],
      });

      criminals = await prisma.criminal.findMany({
        take: 25,
        select: {
          id: true,
          criminalId: true,
          firstName: true,
          lastName: true,
          alias: true,
          mugshotUrl: true,
          status: true,
        },
      });
    }

    return { cases, criminals };
  } catch (error) {
    console.warn("Prisma query failed for studio initial data; querying Neon directly:", error);
    try {
      const neonCriminals = await executeNeonQuery<{
        id: string;
        criminalId: string | null;
        firstName: string;
        lastName: string;
        alias: string | null;
        mugshotUrl: string | null;
        status: string;
      }>(
        `SELECT id, "criminalId", "firstName", "lastName", alias, "mugshotUrl", status FROM "Criminal" ORDER BY "createdAt" DESC LIMIT 25;`
      );
      const fallbackCriminals: StudioCriminalOption[] = neonCriminals.map((c) => ({
        id: c.id,
        criminalId: c.criminalId || c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        alias: c.alias,
        mugshotUrl: c.mugshotUrl,
        status: c.status,
      }));

      return {
        cases: [
          {
            id: "case-apex-01",
            caseNumber: "FX-2026-001",
            title: "Operation Apex: Downtown Transit Incident",
            witnesses: [],
          },
        ],
        criminals: fallbackCriminals,
      };
    } catch (fallbackError) {
      console.error("Failed to load studio initial data from Neon fallback:", fallbackError);
      return { cases: [], criminals: [] };
    }
  }
}

/**
 * Executes a forensic vector similarity search against Neon PostgreSQL pgvector.
 * Uses HNSW cosine distance indexing to return top matching suspect candidates.
 */
export async function searchCriminalsByPgVector(
  vector: number[],
  limit = 5
): Promise<FormattedSuspectCandidate[]> {
  return searchSuspectsByVector(vector, limit);
}


export async function attachSketchToCase(data: {
  caseId: string;
  witnessId?: string;
  imageUrl: string;
  description?: string;
}) {
  try {
    const session = await getServerSession();
    if (!session?.user) {
      return { error: "Unauthorized: Active session required." };
    }
    if (!data.imageUrl || data.imageUrl.startsWith("data:")) {
      return { error: "Inline Base64 image payloads cannot be stored directly in the database. Use saveSketchToVault." };
    }

    const normalizedRef = extractTigrisStorageKey(data.imageUrl) || data.imageUrl;

    const sketch = await prisma.sketch.create({
      data: {
        caseId: data.caseId,
        witnessId: data.witnessId || null,
        imageUrl: normalizedRef,
        description: data.description || "Synthesized AI Forensic Composite Sketch",
      },
    });

    try {
      await prisma.auditLog.create({
        data: {
          action: "SKETCH_GENERATED",
          entityType: "Sketch",
          entityId: sketch.id,
          userId: session.user.id,
          details: {
            caseId: data.caseId,
            witnessId: data.witnessId,
            storageRef: normalizedRef,
          },
        },
      });
    } catch {
      // Non-fatal audit log failure
    }

    try {
      const c = await prisma.case.findFirst({
        where: { OR: [{ id: data.caseId }, { caseNumber: data.caseId }] },
        select: { caseNumber: true, title: true },
      });
      broadcastForensicEvent({
        type: "SKETCH_GENERATED",
        data: {
          id: sketch.id,
          imageUrl: normalizedRef.startsWith("/") || normalizedRef.startsWith("http")
            ? normalizedRef
            : `/api/storage?key=${encodeURIComponent(normalizedRef)}`,
          title: sketch.description || "Forensic Composite Sketch",
          prompt: sketch.description,
          caseId: sketch.caseId,
          caseNumber: c?.caseNumber || "FX-2026-185",
          caseTitle: c?.title || "Active Case",
          createdAt: sketch.createdAt.toISOString(),
        },
        timestamp: Date.now(),
      });
    } catch (evErr) {
      console.warn("Broadcast sketch attach notice:", evErr);
    }

    revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
    revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
    revalidatePath("/sketch");
    revalidatePath("/dashboard");
    revalidatePath(`/cases/${data.caseId}`);
    return { success: true, sketch };
  } catch (error: unknown) {
    console.error("Failed to attach sketch to case:", error);
    return { error: error instanceof Error ? error.message : "Failed to save sketch." };
  }
}

export async function saveRecognitionMatch(data: {
  sketchId: string;
  criminalId: string;
  matchScore: number;
  status?: "PENDING" | "CONFIRMED" | "REJECTED";
}) {
  try {
    const session = await getServerSession();
    if (!session?.user) {
      return { error: "Unauthorized: Active session required." };
    }

    const criminal = await prisma.criminal.findFirst({
      where: {
        OR: [
          { id: data.criminalId },
          { criminalId: data.criminalId },
        ],
      },
    });

    if (!criminal) {
      return { error: "Target criminal record not found." };
    }

    const recResult = await prisma.recognitionResult.create({
      data: {
        sketchId: data.sketchId,
        criminalId: criminal.id,
        matchScore: data.matchScore,
        status: data.status || "CONFIRMED",
      },
      include: {
        sketch: {
          select: {
            id: true,
            caseId: true,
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
    });

    // Automatically link suspect to the Case if sketch is associated with a case
    if (recResult.sketch?.caseId) {
      await prisma.caseSuspect.upsert({
        where: {
          caseId_criminalId: {
            caseId: recResult.sketch.caseId,
            criminalId: criminal.id,
          },
        },
        update: {
          status: "PRIMARY_SUSPECT",
          role: "DIRECT_INVOLVEMENT",
          matchConfidence: Math.round(data.matchScore * 100),
          notes: `Automated link from composite sketch match (${Math.round(data.matchScore * 100)}% confidence).`,
        },
        create: {
          caseId: recResult.sketch.caseId,
          criminalId: criminal.id,
          status: "PRIMARY_SUSPECT",
          role: "DIRECT_INVOLVEMENT",
          matchConfidence: Math.round(data.matchScore * 100),
          notes: `Automated link from composite sketch match (${Math.round(data.matchScore * 100)}% confidence).`,
        },
      }).catch((e) => {
        console.warn("Could not upsert CaseSuspect for sketch match:", e);
      });
    }

    try {
      await prisma.auditLog.create({
        data: {
          action: "MATCH_CONFIRMED",
          entityType: "RecognitionResult",
          entityId: recResult.id,
          details: {
            sketchId: data.sketchId,
            criminalId: criminal.id,
            matchScore: data.matchScore,
            caseNumber: recResult.sketch?.case?.caseNumber,
          },
        },
      });
    } catch {
      // Non-fatal
    }

    try {
      revalidatePath("/sketch");
      revalidatePath("/dashboard/criminals");
      revalidatePath(`/dashboard/criminals/${criminal.id}`);
      if (recResult.sketch?.caseId) {
        revalidatePath(`/case-details/${recResult.sketch.case?.caseNumber || recResult.sketch.caseId}`);
      }
    } catch {
      // Revalidation ignored outside request context
    }

    return { success: true, result: recResult };
  } catch (error: unknown) {
    console.error("Failed to save recognition match:", error);
    return { error: error instanceof Error ? error.message : "Failed to confirm match." };
  }
}

/**
 * Persists a synthesized forensic composite sketch directly to Tigris Object Storage (S3),
 * registers a permanent Sketch record in Neon PostgreSQL, and cross-catalogs it as an official
 * Case Evidence record for complete bidirectional case visibility.
 */
export async function saveSketchToVault(data: {
  caseId: string;
  witnessId?: string | null;
  imageDataUrl: string;
  description?: string;
  promptUsed?: string;
  metadata?: Record<string, unknown>;
}): Promise<{
  success: boolean;
  sketch?: { id: string; description: string | null; [key: string]: unknown };
  evidenceId?: string;
  fileUrl?: string;
  caseNumber?: string;
  error?: string;
}> {
  try {
    const session = await getServerSession();
    if (!session?.user) {
      return { success: false, error: "Unauthorized: Active investigator session required to save sketches." };
    }
    const sessionUserId = session.user.id;

    if (!data.caseId) {
      return { success: false, error: "Case ID is required to save sketch to case vault." };
    }

    if (!data.imageDataUrl) {
      return { success: false, error: "No synthesized sketch image provided." };
    }

    // Verify target case exists
    const targetCase = await prisma.case.findFirst({
      where: {
        OR: [{ id: data.caseId }, { caseNumber: data.caseId }],
      },
      select: { id: true, caseNumber: true, title: true },
    });

    if (!targetCase) {
      return { success: false, error: `Target case "${data.caseId}" not found in database.` };
    }

    const realCaseId = targetCase.id;
    const sketchId = crypto.randomUUID();
    let storageKey = "";
    let persistedRef = "";
    let authorizedUrl = "";
    let mimeType = "image/png";
    let ext = "png";
    let fileSize = 0;
    let sha256Hash = "";

    // Case 1: Existing private Tigris reference (/api/storage?key=..., Tigris URL, or raw storage key)
    const existingTigrisKey = extractTigrisStorageKey(data.imageDataUrl);
    if (existingTigrisKey && !data.imageDataUrl.startsWith("data:")) {
      const head = await tigris.send(
        new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: existingTigrisKey })
      );
      if (!head.ContentLength || head.ContentLength <= 0) {
        return { success: false, error: "Referenced Tigris sketch object is empty or missing." };
      }
      storageKey = existingTigrisKey;
      persistedRef = existingTigrisKey;
      authorizedUrl = `/api/storage?key=${encodeURIComponent(existingTigrisKey)}`;
      mimeType = (head.ContentType || "image/png").toLowerCase();
      ext = storageKey.split(".").pop() || "png";
      fileSize = head.ContentLength;
      sha256Hash = head.Metadata?.sha256 || crypto.createHash("sha256").update(existingTigrisKey + (head.ETag || "")).digest("hex");
    } else if (
      (data.imageDataUrl.startsWith("http://") || data.imageDataUrl.startsWith("https://")) &&
      !data.imageDataUrl.includes("tigris.dev")
    ) {
      // Case 2: External non-Tigris URL
      const sketch = await prisma.sketch.create({
        data: {
          caseId: realCaseId,
          witnessId: data.witnessId || null,
          imageUrl: data.imageDataUrl,
          description: data.description || `AI Forensic Composite Sketch (${targetCase.caseNumber})`,
        },
      });

      try {
        broadcastForensicEvent({
          type: "SKETCH_GENERATED",
          data: {
            id: sketch.id,
            imageUrl: sketch.imageUrl,
            title: sketch.description || "Forensic Composite Sketch",
            prompt: data.promptUsed,
            caseId: sketch.caseId,
            caseNumber: targetCase.caseNumber,
            caseTitle: targetCase.title,
            createdAt: sketch.createdAt.toISOString(),
          },
          timestamp: Date.now(),
        });
      } catch (evErr) {
        console.warn("Broadcast remote sketch event notice:", evErr);
      }

      revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
      revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
      revalidatePath("/sketch");
      revalidatePath("/dashboard");
      revalidatePath(`/cases/${realCaseId}`);

      return {
        success: true,
        sketch,
        fileUrl: data.imageDataUrl,
        caseNumber: targetCase.caseNumber,
      };
    } else {
      // Case 3: Inline Base64/SVG data URI — validate, upload to private Tigris, verify, never store Base64 in DB
      const validated = decodeAndValidateDataUri(data.imageDataUrl);
      mimeType = validated.mimeType;
      ext = validated.ext;
      fileSize = validated.size;
      sha256Hash = crypto.createHash("sha256").update(validated.buffer).digest("hex");
      storageKey = `sketches/${realCaseId}/${sketchId}.${ext}`;

      const putRes = await tigris.send(
        new PutObjectCommand({
          Bucket: TIGRIS_BUCKET,
          Key: storageKey,
          Body: validated.buffer,
          ContentType: validated.mimeType,
          Metadata: { sha256: sha256Hash, "case-id": realCaseId, "sketch-id": sketchId },
        })
      );
      const headVerify = await tigris.send(
        new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: storageKey })
      );
      if (!headVerify.ContentLength || headVerify.ContentLength !== validated.size) {
        return { success: false, error: "Uploaded sketch integrity check failed in Tigris storage." };
      }

      void persistDerivativesForUpload({
        sourceKey: storageKey,
        sourceBuffer: validated.buffer,
        mimeType: validated.mimeType,
        versionHint: putRes.ETag || headVerify.ETag,
      });

      persistedRef = storageKey;
      authorizedUrl = `/api/storage?key=${encodeURIComponent(storageKey)}`;
    }

    // 1. Insert permanent Sketch entity (stores compact Tigris storage key only)
    const sketch = await prisma.sketch.create({
      data: {
        id: sketchId,
        caseId: realCaseId,
        witnessId: data.witnessId || null,
        imageUrl: persistedRef,
        description: data.description || `AI Forensic Composite Sketch (${targetCase.caseNumber})`,
      },
    });

    try {
      broadcastForensicEvent({
        type: "SKETCH_GENERATED",
        data: {
          id: sketch.id,
          imageUrl: authorizedUrl,
          title: sketch.description || "Forensic Composite Sketch",
          prompt: data.promptUsed,
          caseId: sketch.caseId,
          caseNumber: targetCase.caseNumber,
          caseTitle: targetCase.title,
          createdAt: sketch.createdAt.toISOString(),
        },
        timestamp: Date.now(),
      });
    } catch (evErr) {
      console.warn("Broadcast sketch event notice:", evErr);
    }

    // 2. Dual-catalog into Case Evidence using authorized route reference (never public bucket URL or Base64)
    let evidenceId: string | undefined;
    try {
      const evidence = await prisma.evidence.create({
        data: {
          caseId: realCaseId,
          title: `Composite Sketch - ${targetCase.caseNumber}`,
          description: data.promptUsed
            ? `Witness-guided AI synthesis: "${data.promptUsed.slice(0, 150)}..."`
            : "Synthesized AI Forensic Composite Portrait",
          category: "IMAGE",
          source: "INVESTIGATOR",
          status: "VERIFIED",
          fileName: `composite_sketch_${sketchId.slice(0, 8)}.${ext}`,
          storageKey,
          mimeType,
          fileSize,
          sha256Hash,
          fileUrl: authorizedUrl,
          metadata: {
            sketchId: sketch.id,
            isAiCompositeSketch: true,
            engine: String(data.metadata?.engine || "Forensix-SD15-Procedural"),
            confidenceScore: Number(data.metadata?.confidenceScore || 96.4),
            promptUsed: data.promptUsed,
          },
          uploadedBy: sessionUserId,
        },
      });
      evidenceId = evidence.id;
    } catch (evErr) {
      console.warn("Evidence dual-catalog notice:", evErr);
    }

    // 3. Immutable Audit Log
    try {
      await prisma.auditLog.create({
        data: {
          action: "SKETCH_PERSISTED_TO_VAULT",
          entityType: "Sketch",
          entityId: sketch.id,
          userId: sessionUserId,
          details: {
            caseId: realCaseId,
            caseNumber: targetCase.caseNumber,
            evidenceId,
            storageKey,
            sha256Hash,
            witnessId: data.witnessId,
          },
        },
      });
    } catch {
      // Non-fatal
    }

    try {
      revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
      revalidateTag(CACHE_TAGS.CASES, { expire: 0 });
      revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });
      revalidatePath("/sketch");
      revalidatePath("/dashboard");
      revalidatePath(`/cases/${targetCase.caseNumber}`);
      revalidatePath(`/cases/${realCaseId}`);
      revalidatePath(`/case-details/${targetCase.caseNumber}`);
      revalidatePath(`/case-details/${realCaseId}`);
      revalidatePath(`/dashboard/cases/${realCaseId}`);
      revalidatePath(`/dashboard/cases/${targetCase.caseNumber}`);
    } catch {
      // Revalidation ignored outside request context
    }

    return {
      success: true,
      sketch,
      evidenceId,
      fileUrl: authorizedUrl,
      caseNumber: targetCase.caseNumber,
    };
  } catch (error: unknown) {
    console.error("Failed to save sketch to vault:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to persist sketch to case vault.",
    };
  }
}

export async function clearRecentSketches() {
  try {
    const session = await getServerSession();
    if (!session?.user) {
      return { success: false, error: "Unauthorized" };
    }
    if ((session.user as { role?: string }).role !== "ADMIN") {
      return { success: false, error: "Forbidden: ADMIN role required." };
    }

    await Promise.all([
      prisma.sketch.deleteMany().catch(() => {}),
      prisma.generationJob.deleteMany().catch(() => {}),
    ]);
    revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
    revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });

    try {
      broadcastForensicEvent({
        type: "SKETCH_GENERATED",
        data: {
          id: "__CLEARED__",
          isCleared: true,
          sketches: [],
        },
        timestamp: Date.now(),
      });
    } catch {
      // ignore
    }

    revalidatePath("/dashboard");
    revalidatePath("/sketch");
    return { success: true };
  } catch (err: unknown) {
    console.error("Error clearing sketches:", err);
    return { success: false, error: err instanceof Error ? err.message : "Failed to clear sketches." };
  }
}

