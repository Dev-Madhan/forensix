/**
 * Safe, idempotent, resumable backfill script to migrate legacy inline Base64 `data:` URI
 * sketches out of PostgreSQL (`Sketch` + `GenerationJob`) into private Tigris storage
 * with SHA-256 deduplication, bounded concurrency, integrity verification, and rollback manifest.
 *
 * - Defaults to DRY-RUN mode (read-only). Pass `--apply` only after explicit approval.
 * - Preserves every database row ID, case link, prompt, metadata, timestamp, and original bytes.
 * - Never prints raw image bytes or sensitive forensic records.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/backfill-sketch-images-to-tigris.ts
 *   npx tsx --env-file=.env scripts/backfill-sketch-images-to-tigris.ts --apply [--concurrency=4]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { prisma, withDbRetry } from "../src/lib/prisma";
import { tigris, TIGRIS_BUCKET } from "../src/lib/tigris";
import { persistDerivativesForUpload } from "../src/lib/tigris-derivatives";
import { decodeAndValidateDataUri } from "../src/lib/image-validation";

const APPLY = process.argv.includes("--apply");
const CONCURRENCY_ARG = process.argv.find((a) => a.startsWith("--concurrency="));
const CONCURRENCY = Math.max(1, Math.min(8, Number(CONCURRENCY_ARG?.split("=")[1]) || 4));
const CHECKPOINT_PATH = path.join(process.cwd(), "scripts", ".backfill-sketches-checkpoint.json");
const ROLLBACK_MANIFEST_PATH = path.join(
  process.cwd(),
  "scripts",
  `.backfill-sketches-rollback-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
);

interface RowItem {
  table: "sketch" | "job";
  id: string;
  caseId: string | null;
  imageUrl: string;
}

interface RollbackEntry {
  table: "sketch" | "job";
  id: string;
  previousRefKind: "data-uri";
  previousSha256: string;
  previousByteLength: number;
  newStorageKey: string;
  migratedAt: string;
}

function loadCheckpoint(): Set<string> {
  if (!fs.existsSync(CHECKPOINT_PATH)) return new Set();
  try {
    const parsed = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8")) as { completed?: string[] };
    return new Set(parsed.completed || []);
  } catch {
    return new Set();
  }
}

function saveCheckpoint(completed: Set<string>) {
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify({ completed: Array.from(completed) }, null, 2));
}

async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = items[index++];
      await fn(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
}

async function main() {
  console.log(`[Backfill Sketches] Mode: ${APPLY ? "APPLY (writes enabled)" : "DRY-RUN (read-only)"}`);
  console.log(`[Backfill Sketches] Concurrency: ${CONCURRENCY}`);

  // Lightweight metadata scan first so we never pull 48 MB in parallel bursts
  const [sketchIds, jobIds, sketchNonData, jobNonData] = await withDbRetry(() =>
    Promise.all([
      prisma.$queryRaw<Array<{ id: string; caseId: string | null }>>`
        SELECT id, "caseId" FROM "Sketch" WHERE "imageUrl" LIKE 'data:%' ORDER BY "createdAt" ASC
      `,
      prisma.$queryRaw<Array<{ id: string; caseId: string | null }>>`
        SELECT id, "caseId" FROM "GenerationJob" WHERE "imageUrl" LIKE 'data:%' ORDER BY "createdAt" ASC
      `,
      prisma.$queryRaw<Array<{ cnt: number }>>`
        SELECT COUNT(*)::int AS cnt FROM "Sketch" WHERE "imageUrl" IS NOT NULL AND "imageUrl" NOT LIKE 'data:%'
      `,
      prisma.$queryRaw<Array<{ cnt: number }>>`
        SELECT COUNT(*)::int AS cnt FROM "GenerationJob" WHERE "imageUrl" IS NOT NULL AND "imageUrl" NOT LIKE 'data:%'
      `,
    ])
  );

  const allRows: RowItem[] = [];
  for (const s of sketchIds) {
    const rec = await withDbRetry(() =>
      prisma.sketch.findUnique({ where: { id: s.id }, select: { imageUrl: true } })
    );
    if (rec?.imageUrl) allRows.push({ table: "sketch", id: s.id, caseId: s.caseId, imageUrl: rec.imageUrl });
  }
  for (const j of jobIds) {
    const rec = await withDbRetry(() =>
      prisma.generationJob.findUnique({ where: { id: j.id }, select: { imageUrl: true } })
    );
    if (rec?.imageUrl) allRows.push({ table: "job", id: j.id, caseId: j.caseId, imageUrl: rec.imageUrl });
  }
  const sketchRows = sketchIds;
  const jobRows = jobIds;

  const existingTigrisRefs = (sketchNonData[0]?.cnt ?? 0) + (jobNonData[0]?.cnt ?? 0);
  const completedSet = APPLY ? loadCheckpoint() : new Set<string>();

  // Deduplicate identical images across Sketch and GenerationJob by SHA-256
  const hashToKey = new Map<string, string>();
  const hashToBytes = new Map<string, number>();
  const uploadedHashes = new Set<string>();
  const rollbackEntries: RollbackEntry[] = [];

  let totalSourceDbBytes = 0;
  let totalDecodedBytes = 0;
  let duplicateRows = 0;
  let invalidRecords = 0;
  let skippedCheckpointed = 0;
  let migrated = 0;
  let failed = 0;

  interface WorkItem {
    row: RowItem;
    hash: string;
    storageKey: string;
    buffer: Buffer;
    mimeType: string;
    isDuplicateRef: boolean;
  }

  const workItems: WorkItem[] = [];

  for (const row of allRows) {
    const token = `${row.table}:${row.id}`;
    if (completedSet.has(token)) {
      skippedCheckpointed += 1;
      continue;
    }

    totalSourceDbBytes += Buffer.byteLength(row.imageUrl, "utf8");

    try {
      const validated = decodeAndValidateDataUri(row.imageUrl);
      const hash = crypto.createHash("sha256").update(validated.buffer).digest("hex");
      totalDecodedBytes += validated.size;

      const existingKey = hashToKey.get(hash);
      if (existingKey) {
        duplicateRows += 1;
        workItems.push({
          row,
          hash,
          storageKey: existingKey,
          buffer: validated.buffer,
          mimeType: validated.mimeType,
          isDuplicateRef: true,
        });
      } else {
        const safeCase = (row.caseId || "unassigned").replace(/[^a-zA-Z0-9_-]/g, "_");
        // Content-addressed key prevents duplicate uploads across Sketch + GenerationJob
        const storageKey = `sketches/${safeCase}/${hash.slice(0, 24)}.${validated.ext}`;
        hashToKey.set(hash, storageKey);
        hashToBytes.set(hash, validated.size);
        workItems.push({
          row,
          hash,
          storageKey,
          buffer: validated.buffer,
          mimeType: validated.mimeType,
          isDuplicateRef: false,
        });
      }
    } catch (err) {
      invalidRecords += 1;
      console.warn(
        `[Backfill Sketches] Invalid record ${token}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const uniqueDecodedBytes = Array.from(hashToBytes.values()).reduce((sum, n) => sum + n, 0);
  const estimatedNewDbBytes = workItems.reduce((sum, w) => sum + Buffer.byteLength(w.storageKey, "utf8"), 0);

  if (APPLY) {
    // Phase A: upload unique objects first with integrity check (HeadObject)
    const uniqueItems = workItems.filter((w) => !w.isDuplicateRef);
    await runPool(uniqueItems, CONCURRENCY, async (item) => {
      try {
        let etag: string | undefined;
        let exists = false;
        try {
          const head = await tigris.send(
            new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: item.storageKey })
          );
          if (head.ContentLength === item.buffer.byteLength) {
            exists = true;
            etag = head.ETag;
          }
        } catch {
          exists = false;
        }

        if (!exists) {
          const putRes = await tigris.send(
            new PutObjectCommand({
              Bucket: TIGRIS_BUCKET,
              Key: item.storageKey,
              Body: item.buffer,
              ContentType: item.mimeType,
              Metadata: { sha256: item.hash, source: "sketch-backfill" },
            })
          );
          const verifyHead = await tigris.send(
            new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: item.storageKey })
          );
          if (verifyHead.ContentLength !== item.buffer.byteLength) {
            throw new Error(
              `Integrity mismatch after upload: expected ${item.buffer.byteLength}, got ${verifyHead.ContentLength}`
            );
          }
          etag = putRes.ETag || verifyHead.ETag;
        }

        await persistDerivativesForUpload({
          sourceKey: item.storageKey,
          sourceBuffer: item.buffer,
          mimeType: item.mimeType,
          versionHint: etag,
        });

        uploadedHashes.add(item.hash);
      } catch (err) {
        failed += 1;
        console.error(
          `[Backfill Sketches] Upload failed (${item.storageKey}):`,
          err instanceof Error ? err.message : String(err)
        );
      }
    });

    // Phase B: update DB references only for hashes verified in Tigris
    await runPool(workItems, CONCURRENCY, async (item) => {
      if (!uploadedHashes.has(item.hash)) return;
      try {
        if (item.row.table === "sketch") {
          await prisma.sketch.update({ where: { id: item.row.id }, data: { imageUrl: item.storageKey } });
        } else {
          await prisma.generationJob.update({ where: { id: item.row.id }, data: { imageUrl: item.storageKey } });
        }
        const token = `${item.row.table}:${item.row.id}`;
        completedSet.add(token);
        saveCheckpoint(completedSet);
        rollbackEntries.push({
          table: item.row.table,
          id: item.row.id,
          previousRefKind: "data-uri",
          previousSha256: item.hash,
          previousByteLength: item.buffer.byteLength,
          newStorageKey: item.storageKey,
          migratedAt: new Date().toISOString(),
        });
        migrated += 1;
      } catch (err) {
        failed += 1;
        console.error(
          `[Backfill Sketches] DB update failed (${item.row.table}:${item.row.id}):`,
          err instanceof Error ? err.message : String(err)
        );
      }
    });

    if (rollbackEntries.length > 0) {
      fs.writeFileSync(ROLLBACK_MANIFEST_PATH, JSON.stringify(rollbackEntries, null, 2));
      console.log(`[Backfill Sketches] Rollback manifest saved: ${ROLLBACK_MANIFEST_PATH}`);
    }
  }

  const summary = {
    mode: APPLY ? "APPLY" : "DRY-RUN",
    totalRecordsScanned: allRows.length + existingTigrisRefs,
    sketchDataUriRows: sketchRows.length,
    jobDataUriRows: jobRows.length,
    base64ImagesDiscovered: allRows.length,
    existingTigrisReferences: existingTigrisRefs,
    uniqueImages: hashToKey.size,
    duplicateImages: duplicateRows,
    invalidRecords,
    skippedCheckpointed,
    sourceDbMB: +(totalSourceDbBytes / 1048576).toFixed(2),
    decodedTotalMB: +(totalDecodedBytes / 1048576).toFixed(2),
    estimatedTigrisUploadMB: +(uniqueDecodedBytes / 1048576).toFixed(2),
    expectedDbStorageReductionMB: +((totalSourceDbBytes - estimatedNewDbBytes) / 1048576).toFixed(2),
    migrated,
    failed,
  };

  console.log("[Backfill Sketches] Summary:", JSON.stringify(summary, null, 2));
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[Backfill Sketches] Fatal error:", err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
