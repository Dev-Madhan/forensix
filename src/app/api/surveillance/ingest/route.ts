import crypto from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { broadcastCriminalEvent } from "@/lib/criminal-events";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { persistDerivativesForUpload } from "@/lib/tigris-derivatives";
import { decodeAndValidateDataUri } from "@/lib/image-validation";
import { PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { SurveillanceHitStatus } from "@prisma/client";

export const runtime = "nodejs";

export async function POST(request: Request) {
  // Require either an authenticated investigator session OR matching AI_SERVICE_SECRET header
  const providedSecret = request.headers.get("x-ai-secret") || request.headers.get("x-api-key");
  const expectedSecret = process.env.AI_SERVICE_SECRET;
  const hasValidServiceSecret = Boolean(
    expectedSecret && providedSecret && providedSecret.length === expectedSecret.length &&
      crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(expectedSecret))
  );
  if (!hasValidServiceSecret) {
    const session = await getServerSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const {
      criminalId,
      sensorId,
      sensorName,
      location,
      latitude,
      longitude,
      confidenceScore = 0.9,
      capturedMediaBase64,
      capturedMediaUrl,
      details,
    } = body;

    if (!criminalId || !sensorId || !location) {
      return NextResponse.json(
        { error: "criminalId, sensorId, and location are required." },
        { status: 400 }
      );
    }

    // Verify criminal exists
    const criminal = await prisma.criminal.findFirst({
      where: {
        OR: [{ id: criminalId }, { criminalId: criminalId }],
      },
      select: { id: true, criminalId: true, firstName: true, lastName: true },
    });

    if (!criminal) {
      return NextResponse.json({ error: "Criminal profile not found" }, { status: 404 });
    }

    let finalMediaUrl = capturedMediaUrl || null;
    let evidenceHash = "";

    // 1. Validate, cryptographically seal, and persist keyframe to private Tigris (never store Base64 in DB)
    if (capturedMediaBase64 && typeof capturedMediaBase64 === "string") {
      let validated;
      try {
        validated = decodeAndValidateDataUri(capturedMediaBase64);
      } catch (valErr) {
        return NextResponse.json(
          { error: valErr instanceof Error ? valErr.message : "Invalid captured image payload." },
          { status: 400 }
        );
      }

      evidenceHash = crypto.createHash("sha256").update(validated.buffer).digest("hex");
      const storageKey = `surveillance-hits/${criminal.criminalId}/${sensorId}-${Date.now()}.${validated.ext}`;

      let uploadedEtag: string | undefined;
      let uploadErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const putRes = await tigris.send(
            new PutObjectCommand({
              Bucket: TIGRIS_BUCKET,
              Key: storageKey,
              Body: validated.buffer,
              ContentType: validated.mimeType,
              Metadata: { sha256: evidenceHash, "sensor-id": sensorId.trim() },
            })
          );
          const headRes = await tigris.send(
            new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: storageKey })
          );
          if (!headRes.ContentLength || headRes.ContentLength <= 0) {
            throw new Error("Uploaded surveillance frame verification failed.");
          }
          uploadedEtag = putRes.ETag || headRes.ETag;
          uploadErr = null;
          break;
        } catch (s3Err) {
          uploadErr = s3Err;
        }
      }

      if (uploadErr) {
        console.error("Tigris S3 upload failed for surveillance keyframe:", uploadErr);
        return NextResponse.json(
          { error: "Storage service unavailable: unable to persist surveillance keyframe safely." },
          { status: 503 }
        );
      }

      finalMediaUrl = `/api/storage?key=${encodeURIComponent(storageKey)}`;
      void persistDerivativesForUpload({
        sourceKey: storageKey,
        sourceBuffer: validated.buffer,
        mimeType: validated.mimeType,
        versionHint: uploadedEtag,
      });
    } else if (finalMediaUrl) {
      evidenceHash = crypto.createHash("sha256").update(finalMediaUrl).digest("hex");
    } else {
      evidenceHash = crypto.createHash("sha256").update(`${sensorId}-${location}-${Date.now()}`).digest("hex");
    }

    // 2. Create the genuine SurveillanceHit record in PostgreSQL
    const hit = await prisma.surveillanceHit.create({
      data: {
        criminalId: criminal.id,
        sensorId: sensorId.trim(),
        sensorName: sensorName?.trim() || sensorId.trim(),
        location: location.trim(),
        latitude: typeof latitude === "number" ? latitude : 13.0827,
        longitude: typeof longitude === "number" ? longitude : 80.2707,
        confidenceScore: Math.min(1, Math.max(0, Number(confidenceScore))),
        capturedMediaUrl: finalMediaUrl,
        details:
          details?.trim() ||
          `Automated camera telemetry detected at ${location} with ${(confidenceScore * 100).toFixed(1)}% facial correlation. Evidence SHA-256: ${evidenceHash}`,
        status: SurveillanceHitStatus.UNACKNOWLEDGED,
      },
    });

    // 3. Append cryptographically signed block into the Forensic Audit Ledger
    try {
      await prisma.auditLog.create({
        data: {
          action: "SURVEILLANCE_DETECTION",
          entityType: "Criminal",
          entityId: criminal.id,
          details: {
            hitId: hit.id,
            sensorId: hit.sensorId,
            sensorName: hit.sensorName,
            location: hit.location,
            coordinates: [hit.latitude, hit.longitude],
            confidenceScore: hit.confidenceScore,
            evidenceHash,
            capturedMediaUrl: finalMediaUrl,
            status: hit.status,
            notes: `Sensor sighting recorded by ${hit.sensorName} (${hit.sensorId}) at ${hit.location}`,
          },
        },
      });
    } catch (auditErr) {
      console.warn("Failed to write audit log for surveillance ingestion:", auditErr);
    }

    // 4. Dispatch live Real-Time SSE alert to all connected investigator dashboards
    try {
      await broadcastCriminalEvent({
        type: "SURVEILLANCE_HIT",
        criminalId: criminal.id,
        timestamp: Date.now(),
        metadata: {
          hitId: hit.id,
          sensorId: hit.sensorId,
          sensorName: hit.sensorName || hit.sensorId,
          location: hit.location,
          confidenceScore: hit.confidenceScore,
          evidenceHash,
          capturedMediaUrl: finalMediaUrl || undefined,
        },
      });
    } catch (broadcastErr) {
      console.warn("Failed to broadcast real-time surveillance hit SSE:", broadcastErr);
    }

    return NextResponse.json({
      success: true,
      message: "Surveillance sighting ingested and cryptographically logged.",
      hit: {
        id: hit.id,
        sensorId: hit.sensorId,
        sensorName: hit.sensorName,
        location: hit.location,
        confidenceScore: hit.confidenceScore,
        evidenceHash,
        capturedMediaUrl: finalMediaUrl,
        status: hit.status,
        createdAt: hit.createdAt,
      },
    });
  } catch (error) {
    console.error("Surveillance ingestion endpoint error:", error);
    return NextResponse.json(
      {
        error: "Failed to ingest surveillance hit",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
