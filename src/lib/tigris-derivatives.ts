import crypto from "node:crypto";
import sharp from "sharp";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";

export const ALLOWED_DERIVATIVE_WIDTHS = [64, 128, 256, 512, 1024] as const;
export type DerivativeWidth = (typeof ALLOWED_DERIVATIVE_WIDTHS)[number];

export const RESIZABLE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

export const DERIVATIVE_PREFIX = "derivatives/";

const globalForDerivatives = globalThis as unknown as {
  __forensixInFlightDerivatives?: Map<string, Promise<{ body: Uint8Array; etag: string } | null>>;
  __forensixSourceMetaCache?: Map<string, { version: string; contentType: string; expiresAt: number }>;
};

const SOURCE_META_TTL_MS = 5 * 60 * 1000;

function getInFlightMap() {
  if (!globalForDerivatives.__forensixInFlightDerivatives) {
    globalForDerivatives.__forensixInFlightDerivatives = new Map();
  }
  return globalForDerivatives.__forensixInFlightDerivatives;
}

function getSourceMetaCache() {
  if (!globalForDerivatives.__forensixSourceMetaCache) {
    globalForDerivatives.__forensixSourceMetaCache = new Map();
  }
  return globalForDerivatives.__forensixSourceMetaCache;
}

export function sanitizeVersionToken(raw: string | null | undefined): string {
  const cleaned = (raw || "v1").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return cleaned || "v1";
}

/**
 * Computes the separate, non-destructive Tigris derivative key.
 * Original forensic files are NEVER modified or overwritten.
 */
export function buildDerivativeKey(
  sourceKey: string,
  sourceVersion: string,
  width: DerivativeWidth
): string {
  const safeVersion = sanitizeVersionToken(sourceVersion);
  const safeKey = sourceKey.replace(/^\/+/, "");
  return `${DERIVATIVE_PREFIX}${safeVersion}/${width}w/${safeKey}.webp`;
}

/**
 * Generates a WebP preview buffer at the requested width without enlarging smaller images.
 * Returns null safely if image decoding fails.
 */
export async function generateWebpDerivative(
  sourceBuffer: Buffer,
  width: DerivativeWidth
): Promise<Buffer | null> {
  try {
    return await sharp(sourceBuffer)
      .rotate()
      .resize({
        width,
        withoutEnlargement: true,
        fit: "inside",
      })
      .webp({ quality: 78 })
      .toBuffer();
  } catch (err) {
    console.warn(`[Tigris Derivatives] Resize failed for width=${width}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Resolves the source object's ETag/version token with a 5-minute in-process metadata cache
 * so repeated derivative requests do not issue redundant HeadObject calls.
 */
export async function getSourceVersionMetadata(
  sourceKey: string
): Promise<{ version: string; contentType: string } | null> {
  const metaCache = getSourceMetaCache();
  const cached = metaCache.get(sourceKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { version: cached.version, contentType: cached.contentType };
  }

  try {
    const head = await tigris.send(
      new HeadObjectCommand({
        Bucket: TIGRIS_BUCKET,
        Key: sourceKey,
      })
    );
    const version = sanitizeVersionToken(head.ETag);
    const contentType = (head.ContentType || "image/jpeg").toLowerCase();
    if (metaCache.size > 500) {
      const oldest = metaCache.keys().next().value;
      if (oldest) metaCache.delete(oldest);
    }
    metaCache.set(sourceKey, { version, contentType, expiresAt: Date.now() + SOURCE_META_TTL_MS });
    return { version, contentType };
  } catch {
    return null;
  }
}

/**
 * Pre-generates and persists WebP preview derivatives (64–1024px)
 * under `derivatives/<version>/<w>w/<sourceKey>.webp` in parallel.
 * Skips widths larger than the source image to avoid unnecessary upscaled copies.
 * Safe and best-effort: failures never block or corrupt the original upload.
 */
export async function persistDerivativesForUpload(params: {
  sourceKey: string;
  sourceBuffer: Buffer;
  mimeType: string;
  versionHint?: string;
  widths?: readonly DerivativeWidth[];
}): Promise<{ generated: number; skipped: boolean; skippedWidths: DerivativeWidth[] }> {
  const mime = (params.mimeType || "").toLowerCase();
  if (!RESIZABLE_MIME_TYPES.has(mime)) {
    return { generated: 0, skipped: true, skippedWidths: [] };
  }

  const version = sanitizeVersionToken(
    params.versionHint || crypto.createHash("sha256").update(params.sourceBuffer).digest("hex").slice(0, 16)
  );
  const requestedWidths = params.widths ?? ALLOWED_DERIVATIVE_WIDTHS;

  let sourceWidth: number | undefined;
  try {
    const meta = await sharp(params.sourceBuffer).metadata();
    sourceWidth = meta.width;
  } catch {
    return { generated: 0, skipped: true, skippedWidths: [] };
  }

  const targetWidths = sourceWidth
    ? requestedWidths.filter((w, idx) => w <= sourceWidth! || idx === 0)
    : requestedWidths;
  const skippedWidths = requestedWidths.filter((w) => !targetWidths.includes(w));

  let generated = 0;
  await Promise.all(
    targetWidths.map(async (width) => {
      const webp = await generateWebpDerivative(params.sourceBuffer, width);
      if (!webp) return;
      const derivativeKey = buildDerivativeKey(params.sourceKey, version, width);
      try {
        await tigris.send(
          new PutObjectCommand({
            Bucket: TIGRIS_BUCKET,
            Key: derivativeKey,
            Body: webp,
            ContentType: "image/webp",
            Metadata: {
              "source-key": params.sourceKey,
              "source-version": version,
              width: String(width),
            },
          })
        );
        generated += 1;
      } catch (err) {
        console.warn(`[Tigris Derivatives] Persist failed (${derivativeKey}):`, err instanceof Error ? err.message : err);
      }
    })
  );

  return { generated, skipped: false, skippedWidths };
}

/**
 * Fetches an existing persistent derivative from Tigris, or generates + persists it
 * on-demand using single-flight deduplication so concurrent requests for the same
 * thumbnail only download the original image ONCE.
 */
export async function getOrCreatePersistentDerivative(params: {
  sourceKey: string;
  sourceVersion: string;
  width: DerivativeWidth;
  contentType: string;
}): Promise<{ body: Uint8Array; etag: string; source: "tigris-persistent" | "generated" } | null> {
  if (!RESIZABLE_MIME_TYPES.has(params.contentType.toLowerCase())) {
    return null;
  }

  const derivativeKey = buildDerivativeKey(params.sourceKey, params.sourceVersion, params.width);
  const expectedEtag = `"${params.sourceVersion}-w${params.width}"`;

  // 1. Check persistent Tigris derivative first (avoids downloading multi-MB original)
  try {
    const existing = await tigris.send(
      new GetObjectCommand({
        Bucket: TIGRIS_BUCKET,
        Key: derivativeKey,
      })
    );
    if (existing.Body) {
      const bytes = await existing.Body.transformToByteArray();
      return {
        body: bytes,
        etag: expectedEtag,
        source: "tigris-persistent",
      };
    }
  } catch (err: unknown) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
    if (e?.name !== "NoSuchKey" && e?.$metadata?.httpStatusCode !== 404) {
      console.warn(`[Tigris Derivatives] Lookup error (${derivativeKey}):`, e?.name || err);
    }
  }

  // 2. Single-flight generation so concurrent misses share ONE original download & resize
  const inFlight = getInFlightMap();
  const existingTask = inFlight.get(derivativeKey);
  if (existingTask) {
    const res = await existingTask;
    return res ? { ...res, source: "generated" } : null;
  }

  const task = (async () => {
    try {
      const original = await tigris.send(
        new GetObjectCommand({
          Bucket: TIGRIS_BUCKET,
          Key: params.sourceKey,
        })
      );
      if (!original.Body) return null;
      const sourceBytes = await original.Body.transformToByteArray();
      const webp = await generateWebpDerivative(Buffer.from(sourceBytes), params.width);
      if (!webp) return null;

      // Persist asynchronously to Tigris so cold server instances never re-download the original
      tigris
        .send(
          new PutObjectCommand({
            Bucket: TIGRIS_BUCKET,
            Key: derivativeKey,
            Body: webp,
            ContentType: "image/webp",
            Metadata: {
              "source-key": params.sourceKey,
              "source-version": params.sourceVersion,
              width: String(params.width),
            },
          })
        )
        .catch((putErr: unknown) => {
          console.warn(
            `[Tigris Derivatives] Async persist warning (${derivativeKey}):`,
            putErr instanceof Error ? putErr.message : putErr
          );
        });

      return { body: new Uint8Array(webp), etag: expectedEtag };
    } catch (err) {
      console.warn(`[Tigris Derivatives] Generation error (${derivativeKey}):`, err instanceof Error ? err.message : err);
      return null;
    } finally {
      inFlight.delete(derivativeKey);
    }
  })();

  inFlight.set(derivativeKey, task);
  const generated = await task;
  return generated ? { ...generated, source: "generated" } : null;
}
