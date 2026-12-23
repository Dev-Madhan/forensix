/**
 * Safe, idempotent backfill script for generating persistent WebP derivatives
 * in Tigris under `derivatives/<sourceETag>/<w>w/<key>.webp`.
 *
 * - NEVER modifies, overwrites, or deletes original forensic objects.
 * - Defaults to DRY-RUN mode (read-only). Pass `--apply` only after explicit approval.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/backfill-tigris-derivatives.ts
 *   npx tsx --env-file=.env scripts/backfill-tigris-derivatives.ts --apply
 */
import { ListObjectsV2Command, HeadObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { tigris, TIGRIS_BUCKET } from "../src/lib/tigris";
import {
  ALLOWED_DERIVATIVE_WIDTHS,
  buildDerivativeKey,
  DERIVATIVE_PREFIX,
  generateWebpDerivative,
  RESIZABLE_MIME_TYPES,
  sanitizeVersionToken,
} from "../src/lib/tigris-derivatives";

const APPLY = process.argv.includes("--apply");

async function objectExists(key: string): Promise<boolean> {
  try {
    await tigris.send(new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function main() {
  console.log(`[Backfill] Mode: ${APPLY ? "APPLY (writes derivatives/ only)" : "DRY-RUN (read-only)"}`);
  console.log(`[Backfill] Bucket: ${TIGRIS_BUCKET}`);

  let continuationToken: string | undefined;
  let scanned = 0;
  let candidates = 0;
  let alreadyExists = 0;
  let created = 0;
  let totalSavedBytes = 0;

  do {
    const page = await tigris.send(
      new ListObjectsV2Command({
        Bucket: TIGRIS_BUCKET,
        ContinuationToken: continuationToken,
      })
    );

    for (const obj of page.Contents || []) {
      const key = obj.Key;
      if (!key || key.startsWith(DERIVATIVE_PREFIX)) continue;
      scanned += 1;

      const head = await tigris.send(new HeadObjectCommand({ Bucket: TIGRIS_BUCKET, Key: key }));
      const contentType = (head.ContentType || "").toLowerCase();
      if (!RESIZABLE_MIME_TYPES.has(contentType)) continue;

      const version = sanitizeVersionToken(head.ETag);
      const missingWidths = [];
      for (const width of ALLOWED_DERIVATIVE_WIDTHS) {
        const dKey = buildDerivativeKey(key, version, width);
        if (await objectExists(dKey)) {
          alreadyExists += 1;
        } else {
          missingWidths.push({ width, dKey });
        }
      }

      if (missingWidths.length === 0) continue;
      candidates += 1;

      if (!APPLY) {
        console.log(
          `[DRY-RUN] Would generate ${missingWidths.length} derivatives for ${key} (${((obj.Size || 0) / 1024).toFixed(1)} KB, ${contentType})`
        );
        continue;
      }

      const original = await tigris.send(new GetObjectCommand({ Bucket: TIGRIS_BUCKET, Key: key }));
      if (!original.Body) continue;
      const sourceBytes = Buffer.from(await original.Body.transformToByteArray());

      for (const { width, dKey } of missingWidths) {
        const webp = await generateWebpDerivative(sourceBytes, width);
        if (!webp) continue;
        await tigris.send(
          new PutObjectCommand({
            Bucket: TIGRIS_BUCKET,
            Key: dKey,
            Body: webp,
            ContentType: "image/webp",
            Metadata: {
              "source-key": key,
              "source-version": version,
              width: String(width),
            },
          })
        );
        created += 1;
        totalSavedBytes += Math.max(0, sourceBytes.byteLength - webp.byteLength);
      }
      console.log(`[APPLY] Generated ${missingWidths.length} derivatives for ${key}`);
    }

    continuationToken = page.NextContinuationToken;
  } while (continuationToken);

  console.log("[Backfill] Summary:", {
    mode: APPLY ? "APPLY" : "DRY-RUN",
    scanned,
    candidates,
    alreadyExists,
    created,
    estimatedReductionMB: Number((totalSavedBytes / 1048576).toFixed(2)),
  });
}

main().catch((err) => {
  console.error("[Backfill] Error:", err);
  process.exit(1);
});
