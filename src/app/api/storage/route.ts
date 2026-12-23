import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";
import { getServerSession } from "@/lib/session";
import {
  ALLOWED_DERIVATIVE_WIDTHS,
  getOrCreatePersistentDerivative,
  getSourceVersionMetadata,
  RESIZABLE_MIME_TYPES,
  type DerivativeWidth,
} from "@/lib/tigris-derivatives";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_PREFIXES = [
  "cases/",
  "criminals/",
  "sketches/",
  "fingerprints/",
  "surveillance/",
  "surveillance-hits/",
  "evidence/",
];

const ALLOWED_WIDTH_SET = new Set<number>(ALLOWED_DERIVATIVE_WIDTHS);

interface CachedDerivative {
  body: Uint8Array;
  etag: string;
  contentType: string;
  expiresAt: number;
}

const DERIVATIVE_TTL_MS = 10 * 60 * 1000; // 10 min warm in-process cache
const MAX_CACHE_BYTES = 24 * 1024 * 1024; // 24 MB cap
const MAX_CACHE_ENTRIES = 80;

const globalForCache = globalThis as unknown as {
  __forensixDerivativeCache?: Map<string, CachedDerivative>;
  __forensixDerivativeBytes?: number;
};

function getDerivativeCache() {
  if (!globalForCache.__forensixDerivativeCache) {
    globalForCache.__forensixDerivativeCache = new Map();
    globalForCache.__forensixDerivativeBytes = 0;
  }
  return globalForCache.__forensixDerivativeCache;
}

function cacheDerivative(cacheKey: string, entry: CachedDerivative) {
  const cache = getDerivativeCache();
  const prev = cache.get(cacheKey);
  if (prev) {
    globalForCache.__forensixDerivativeBytes =
      (globalForCache.__forensixDerivativeBytes || 0) - prev.body.byteLength;
    cache.delete(cacheKey);
  }
  while (
    cache.size >= MAX_CACHE_ENTRIES ||
    (globalForCache.__forensixDerivativeBytes || 0) + entry.body.byteLength > MAX_CACHE_BYTES
  ) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (oldest) {
      globalForCache.__forensixDerivativeBytes =
        (globalForCache.__forensixDerivativeBytes || 0) - oldest.body.byteLength;
    }
  }
  if (entry.body.byteLength <= 2 * 1024 * 1024) {
    cache.set(cacheKey, entry);
    globalForCache.__forensixDerivativeBytes =
      (globalForCache.__forensixDerivativeBytes || 0) + entry.body.byteLength;
  }
}

function sanitizeKey(rawKey: string): string | null {
  let key: string;
  try {
    key = decodeURIComponent(rawKey).trim().replace(/^\/+/, "");
  } catch {
    return null;
  }
  if (!key || key.includes("\0") || key.includes("..") || key.includes("\\")) {
    return null;
  }
  if (key.startsWith(`${TIGRIS_BUCKET}/`)) {
    key = key.slice(TIGRIS_BUCKET.length + 1);
  } else if (key.startsWith("forensix-evidence/")) {
    key = key.slice("forensix-evidence/".length);
  }
  if (!ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    return null;
  }
  return key;
}

/**
 * Strict private caching policy:
 * - Sensitive case/evidence originals use `private, no-cache, must-revalidate` so revoked
 *   sessions immediately receive 401 while valid sessions benefit from 304 ETag validation.
 * - Non-case mugshot/sketch previews use short-lived private revalidation (`max-age=300, must-revalidate`).
 */
function privateCacheHeaders(isSensitiveEvidence: boolean, extra?: Record<string, string>): Headers {
  const headers = new Headers(extra);
  headers.set(
    "Cache-Control",
    isSensitiveEvidence
      ? "private, no-cache, must-revalidate"
      : "private, max-age=300, must-revalidate"
  );
  headers.set("Vary", "Cookie");
  return headers;
}

export async function GET(request: NextRequest) {
  // Require authenticated investigator session for all private Tigris objects & derivatives
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawKey = searchParams.get("key");
  const rawWidth = searchParams.get("w");

  if (!rawKey) {
    return NextResponse.redirect(new URL("/images/evidence/cctv_footage_01.jpg", request.url));
  }

  const key = sanitizeKey(rawKey);
  if (!key) {
    return NextResponse.json({ error: "Invalid storage key" }, { status: 400 });
  }

  const parsedWidth = rawWidth ? Number.parseInt(rawWidth, 10) : 0;
  const requestedWidth = ALLOWED_WIDTH_SET.has(parsedWidth) ? (parsedWidth as DerivativeWidth) : 0;
  const ifNoneMatch = request.headers.get("if-none-match");

  const isEvidence =
    key.startsWith("cases/") ||
    key.startsWith("evidence/") ||
    key.includes("crime_scene") ||
    key.includes("cctv");
  const fallbackUrl = isEvidence
    ? "/images/evidence/cctv_footage_01.jpg"
    : "/images/suspects/arun-prakash.jpg";

  // Derivative path: Memory LRU -> Persistent Tigris derivative -> Single-flight generate + persist
  if (requestedWidth !== 0) {
    const meta = await getSourceVersionMetadata(key);
    if (meta && RESIZABLE_MIME_TYPES.has(meta.contentType)) {
      const memKey = `${meta.version}:${requestedWidth}:${key}`;
      const cache = getDerivativeCache();
      const memHit = cache.get(memKey);
      if (memHit && memHit.expiresAt > Date.now()) {
        cache.delete(memKey);
        cache.set(memKey, memHit);
        const headers = privateCacheHeaders(isEvidence, {
          "Content-Type": memHit.contentType,
          "Content-Length": memHit.body.byteLength.toString(),
          ETag: memHit.etag,
          "X-Forensix-Derivative": `${requestedWidth}w-webp;src=mem`,
        });
        if (ifNoneMatch && ifNoneMatch === memHit.etag) {
          return new NextResponse(null, { status: 304, headers });
        }
        return new NextResponse(Buffer.from(memHit.body), { status: 200, headers });
      }

      const persistent = await getOrCreatePersistentDerivative({
        sourceKey: key,
        sourceVersion: meta.version,
        width: requestedWidth,
        contentType: meta.contentType,
      });

      if (persistent) {
        cacheDerivative(memKey, {
          body: persistent.body,
          etag: persistent.etag,
          contentType: "image/webp",
          expiresAt: Date.now() + DERIVATIVE_TTL_MS,
        });
        const headers = privateCacheHeaders(isEvidence, {
          "Content-Type": "image/webp",
          "Content-Length": persistent.body.byteLength.toString(),
          ETag: persistent.etag,
          "X-Forensix-Derivative": `${requestedWidth}w-webp;src=${persistent.source}`,
        });
        if (ifNoneMatch && ifNoneMatch === persistent.etag) {
          return new NextResponse(null, { status: 304, headers });
        }
        return new NextResponse(Buffer.from(persistent.body), { status: 200, headers });
      }
      // Safe fallback to original forensic stream if derivative generation failed
    }
  }

  // Full-resolution original forensic streaming path (untouched bytes & metadata)
  try {
    const command = new GetObjectCommand({
      Bucket: TIGRIS_BUCKET,
      Key: key,
      ...(ifNoneMatch ? { IfNoneMatch: ifNoneMatch } : {}),
    });

    const response = await tigris.send(command);

    if (!response.Body) {
      return NextResponse.redirect(new URL(fallbackUrl, request.url));
    }

    const headers = privateCacheHeaders(isEvidence, {
      "Content-Type": response.ContentType || "application/octet-stream",
    });

    if (response.ContentLength) {
      headers.set("Content-Length", response.ContentLength.toString());
    }
    if (response.ETag) {
      headers.set("ETag", response.ETag);
    }

    if (ifNoneMatch && response.ETag && ifNoneMatch === response.ETag) {
      return new NextResponse(null, { status: 304, headers });
    }

    const webStream = response.Body.transformToWebStream();
    return new NextResponse(webStream, {
      status: 200,
      headers,
    });
  } catch (error: unknown) {
    const err = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
    if (err?.name === "NotModified" || err?.$metadata?.httpStatusCode === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: privateCacheHeaders(isEvidence, ifNoneMatch ? { ETag: ifNoneMatch } : undefined),
      });
    }
    if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
      console.error("Storage streaming error for key:", key, err?.name || error);
    }
    return NextResponse.redirect(new URL(fallbackUrl, request.url));
  }
}
