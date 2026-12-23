import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getServerSession } from "@/lib/session";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { persistDerivativesForUpload } from "@/lib/tigris-derivatives";
import { decodeAndValidateDataUri } from "@/lib/image-validation";
import { buildForensicPrompt } from "@/features/sketches/services/sketch-prompt-builder";
import { synthesizeProceduralSketch } from "@/features/sketches/services/forensic-procedural-synthesizer";
import { env } from "@/env";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { broadcastForensicEvent } from "@/lib/forensic-events";

// Maximum duration for Vercel Serverless Function execution (RTX 4050 GPU generation takes ~12-25s)
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Next.js server route proxy for forensic sketch synthesis.
 *
 * Architecture: Synchronous inline generation.
 * The POST handler generates the image directly and returns the complete result.
 * This avoids the in-memory queue + after() pattern which is incompatible with
 * Vercel's stateless serverless containers (each invocation is isolated — the
 * polling GET would hit a different container with no access to the queue state).
 *
 * The DB job record is still created for audit trail and as a fallback for the
 * polling endpoint, but the primary response contains the image directly.
 */
export async function POST(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const rawBody = await request.json();

    const caseId = rawBody.case_id || `CASE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const witnessId = rawBody.witness_id || "WIT-01";
    const attributes = (rawBody.attributes && typeof rawBody.attributes === "object") ? rawBody.attributes : {};
    const prompt = rawBody.prompt || "";
    const sketchStyle = rawBody.sketch_style || "Forensic Graphite (Pencil)";
    const cameraAngle = rawBody.camera_angle || "frontal";
    const ageGroup = rawBody.age_group || "26-35";
    const gender = rawBody.gender || "Male";
    const ethnicity = rawBody.ethnicity || "Unspecified";
    const lightingMood = rawBody.lighting_mood || "neutral_studio";
    const detailLevel = rawBody.detail_level || "Standard";
    const resolution = rawBody.resolution ?? 640;
    const seed = rawBody.seed ?? Math.floor(100000 + Math.random() * 900000);
    const mode = rawBody.mode || (rawBody.prompt?.trim() ? "PROMPT_GENERATION" : "DATASET_COMPOSITE");
    const components = rawBody.components || undefined;

    // Create the Job in the Database for audit trail
    const job = await prisma.generationJob.create({
      data: {
        prompt: prompt || JSON.stringify(attributes),
        status: "PROCESSING",
        caseId: caseId,
      }
    });

    // --- Generate image SYNCHRONOUSLY inline ---
    try {
      // Build the master forensic prompt
      const engineeredPrompt = buildForensicPrompt({
        witnessStatement: prompt,
        attributes,
        sketchStyle,
        cameraAngle,
        ageGroup,
        gender,
        ethnicity,
        lightingMood,
        detailLevel,
      });

      let finalImageUrl: string | null = null;
      let generationEngine: string = "procedural_svg_fallback";
      let fastApiMetadata: Record<string, unknown> = {};

      // Strategy 1: Local FastAPI AI Microservice (GPU via ngrok tunnel)
      const aiServiceUrl = (env.AI_SERVICE_URL || "http://localhost:8000").replace(/\/$/, "");
      const aiSecret = env.AI_SERVICE_SECRET || "";

      try {
        const requestId = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const steps = detailLevel === "Master" ? 36 : detailLevel === "Draft" ? 14 : 24;
        const controlStrength = typeof rawBody.control_strength === "number" ? rawBody.control_strength : undefined;

        const fastApiRes = await fetch(`${aiServiceUrl}/api/v1/sketch/generate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-AI-Secret": aiSecret,
            "X-Request-ID": requestId,
            "bypass-tunnel-reminder": "true",
            "ngrok-skip-browser-warning": "true",
          },
          body: JSON.stringify({
            mode,
            case_id: caseId,
            witness_id: witnessId,
            attributes: mode === "DATASET_COMPOSITE" ? attributes : undefined,
            components: mode === "DATASET_COMPOSITE" ? components : undefined,
            seed,
            resolution: typeof resolution === "number" ? Math.min(resolution, 512) : 512,
            steps,
            ...(controlStrength !== undefined ? { control_strength: controlStrength } : {}),
            sketch_style: sketchStyle,
            camera_angle: cameraAngle,
            age_group: ageGroup,
            gender,
            ethnicity,
            lighting_mood: lightingMood,
            detail_level: detailLevel,
            prompt: mode === "PROMPT_GENERATION" ? (prompt.trim() || undefined) : undefined,
          }),
          signal: AbortSignal.timeout(50_000), // 50s hard timeout (leaves 10s buffer in 60s maxDuration)
        });

        if (fastApiRes.ok) {
          const fastApiData = await fastApiRes.json();
          const imageRelativeUrl: string | undefined = fastApiData.image?.url;

          // Capture metadata from the AI service response
          fastApiMetadata = fastApiData.metadata || {};
          if (fastApiData.llm_analysis) {
            fastApiMetadata.llm_analysis = fastApiData.llm_analysis;
          }

          if (imageRelativeUrl) {
            const imageAbsoluteUrl = `${aiServiceUrl}${imageRelativeUrl.startsWith("/") ? "" : "/"}${imageRelativeUrl}`;
            const imgRes = await fetch(imageAbsoluteUrl, {
              headers: {
                "bypass-tunnel-reminder": "true",
                "ngrok-skip-browser-warning": "true",
              },
              signal: AbortSignal.timeout(15_000),
            });

            if (imgRes.ok) {
              const imgBuffer = await imgRes.arrayBuffer();
              const b64 = Buffer.from(imgBuffer).toString("base64");
              const contentType = fastApiData.image?.content_type || "image/png";
              finalImageUrl = `data:${contentType};base64,${b64}`;
              generationEngine = "diffusion_local_sd15_controlnet";
            } else {
              console.warn(`[AI Route] Image fetch failed: HTTP ${imgRes.status}`);
            }
          }
        } else {
          const errText = await fastApiRes.text().catch(() => "");
          console.warn(`[AI Route] FastAPI returned HTTP ${fastApiRes.status}: ${errText.slice(0, 200)}`);
        }
      } catch (fastApiErr) {
        console.warn("[AI Route] Local ai-service unavailable, trying cloud fallback.", fastApiErr instanceof Error ? fastApiErr.message : "");
      }

      // Strategy 2: Gemini / Imagen 3 Cloud API (if Strategy 1 failed)
      if (!finalImageUrl) {
        const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
        if (geminiKey) {
          try {
            const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${geminiKey}`;
            const geminiRes = await fetch(geminiEndpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                instances: [{ prompt: engineeredPrompt.prompt }],
                parameters: {
                  sampleCount: 1,
                  aspectRatio: "4:5",
                  negativePrompt: engineeredPrompt.negativePrompt,
                },
              }),
              signal: AbortSignal.timeout(30_000),
            });

            if (geminiRes.ok) {
              const geminiData = await geminiRes.json();
              const b64 = geminiData.predictions?.[0]?.bytesBase64Encoded;
              if (b64) {
                finalImageUrl = `data:image/jpeg;base64,${b64}`;
                generationEngine = "gemini_imagen_3_cloud";
              }
            }
          } catch (geminiErr) {
            console.warn("[AI Route] Gemini image generation failed:", geminiErr);
          }
        }
      }

      // Strategy 3: Resilient High-Fidelity Forensic Procedural SVG Synthesizer
      if (!finalImageUrl) {
        const proceduralResult = synthesizeProceduralSketch({
          witnessStatement: prompt,
          attributes,
          sketchStyle,
          cameraAngle,
          ageGroup,
          gender,
          ethnicity,
          lightingMood,
          detailLevel,
          caseId,
          witnessId,
          seed,
          resolution,
        });
        finalImageUrl = proceduralResult.imageUrl;
        generationEngine = "procedural_svg_fallback";
      }

      // Permanently offload generated image bytes to private Tigris storage.
      // Never persist multi-MB Base64 payloads into GenerationJob or Sketch rows.
      let persistedImageRef: string | null = null;
      let publicResponseUrl: string | null = null;
      let responseContentType = "image/png";
      let imageSizeBytes = 0;
      let sha256Hash: string | null = null;

      if (finalImageUrl && finalImageUrl.startsWith("data:")) {
        const validated = decodeAndValidateDataUri(finalImageUrl);
        responseContentType = validated.mimeType;
        imageSizeBytes = validated.size;
        sha256Hash = crypto.createHash("sha256").update(validated.buffer).digest("hex");

        const safeCase = String(caseId).replace(/[^a-zA-Z0-9_-]/g, "_");
        const storageKey = `sketches/${safeCase}/${job.id}.${validated.ext}`;

        let uploadedEtag: string | undefined;
        let lastUploadErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const putRes = await tigris.send(
              new PutObjectCommand({
                Bucket: TIGRIS_BUCKET,
                Key: storageKey,
                Body: validated.buffer,
                ContentType: validated.mimeType,
                Metadata: {
                  sha256: sha256Hash,
                  "job-id": job.id,
                  "case-id": safeCase,
                },
              })
            );
            // Verify object exists in private Tigris before storing DB reference
            const headRes = await tigris.send(
              new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: storageKey })
            );
            if (!headRes.ContentLength || headRes.ContentLength <= 0) {
              throw new Error("Uploaded sketch object verification returned empty length.");
            }
            uploadedEtag = putRes.ETag || headRes.ETag;
            lastUploadErr = null;
            break;
          } catch (s3Err) {
            lastUploadErr = s3Err;
          }
        }

        if (lastUploadErr) {
          throw new Error(
            `Failed to persist generated sketch to private Tigris storage: ${
              lastUploadErr instanceof Error ? lastUploadErr.message : String(lastUploadErr)
            }`
          );
        }

        persistedImageRef = storageKey;
        publicResponseUrl = `/api/storage?key=${encodeURIComponent(storageKey)}`;

        // Pre-generate persistent WebP derivatives in background keyed by verified S3 ETag
        void persistDerivativesForUpload({
          sourceKey: storageKey,
          sourceBuffer: validated.buffer,
          mimeType: validated.mimeType,
          versionHint: uploadedEtag,
        });
      } else if (finalImageUrl) {
        persistedImageRef = finalImageUrl;
        publicResponseUrl = finalImageUrl;
      }

      // Update Job as COMPLETED in DB (stores compact Tigris storage key only — zero Base64 bloat)
      await prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          imageUrl: persistedImageRef,
        }
      });

      // Broadcast unified forensic event for real-time dashboard updates & dual-persist Sketch
      let caseNumber = "FX-2026-185";
      let caseTitle = "Operation Apex: Downtown Transit Incident";
      let targetCaseId: string | null = null;

      try {
        if (caseId) {
          const c = await prisma.case.findFirst({
            where: { OR: [{ id: caseId }, { caseNumber: caseId }] },
            select: { id: true, caseNumber: true, title: true },
          }).catch(() => null);
          if (c) {
            targetCaseId = c.id;
            caseNumber = c.caseNumber;
            caseTitle = c.title;
          }
        }

        if (!targetCaseId) {
          const latestCase = await prisma.case.findFirst({
            orderBy: { createdAt: "desc" },
            select: { id: true, caseNumber: true, title: true },
          }).catch(() => null);
          if (latestCase) {
            targetCaseId = latestCase.id;
            caseNumber = latestCase.caseNumber;
            caseTitle = latestCase.title;
          }
        }

        const promptText = prompt || (components ? Object.values(components).join(", ") : "Witness Composite");
        const lower = promptText.toLowerCase();
        const genderLabel = lower.includes("female") || lower.includes("woman") ? "Female Suspect" : "Male Suspect";
        const ageMatch = promptText.match(/(\d{2})\s*(?:to\s*(\d{2}))?\s*(?:years|yr|yo|s\b)?/i);
        const title = ageMatch
          ? ageMatch[2]
            ? `${genderLabel} • ~${ageMatch[1]}–${ageMatch[2]} Yrs`
            : `${genderLabel} • ~${ageMatch[1]} Yrs`
          : `${genderLabel} • Composite`;

        // Persist into permanent Sketch entity if valid case exists
        if (targetCaseId && persistedImageRef) {
          await prisma.sketch.create({
            data: {
              id: job.id,
              caseId: targetCaseId,
              witnessId: witnessId || null,
              imageUrl: persistedImageRef,
              description: title,
            },
          }).catch(() => {});
        }

        revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
        revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });

        broadcastForensicEvent({
          type: "SKETCH_GENERATED",
          data: {
            id: job.id,
            imageUrl: publicResponseUrl,
            title,
            prompt: promptText,
            caseId: targetCaseId || undefined,
            caseNumber,
            caseTitle,
            createdAt: new Date().toISOString(),
          },
          timestamp: Date.now(),
        });
      } catch (evErr) {
        console.warn("[AI Route] Broadcast sketch event notice:", evErr);
      }

      // Return lightweight authorized metadata — never return raw Base64 blobs
      return NextResponse.json({
        job_id: job.id,
        status: "completed",
        image: {
          url: publicResponseUrl,
          storage_key: persistedImageRef,
          content_type: responseContentType,
          size_bytes: imageSizeBytes || undefined,
          sha256: sha256Hash || undefined,
        },
        metadata: {
          engine: generationEngine,
          case_id: caseId,
          witness_id: witnessId,
          seed,
          sketch_style: sketchStyle,
          camera_angle: cameraAngle,
          detail_level: detailLevel,
          ...(generationEngine === "procedural_svg_fallback" ? { fallback_notice: "GPU AI worker unreachable — used procedural SVG synthesis." } : {}),
          ...fastApiMetadata,
        },
        llm_analysis: fastApiMetadata.llm_analysis || null,
      });

    } catch (genErr) {
      // Mark job as failed in DB
      const errorMessage = genErr instanceof Error ? genErr.message : "Unknown generation error";
      await prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          error: errorMessage,
        }
      }).catch(() => {}); // Don't let DB error mask the original error

      console.error("[AI Route] Generation failed:", errorMessage);
      return NextResponse.json({
        job_id: job.id,
        status: "failed",
        error: { code: "GENERATION_ERROR", message: errorMessage },
      }, { status: 500 });
    }

  } catch (error: unknown) {
    console.error("[AI Route] Unexpected error in sketch route:", error);
    const message = error instanceof Error ? error.message : "Internal sketch generator error";
    return NextResponse.json({ error: { code: "GENERATION_ERROR", message } }, { status: 500 });
  }
}
