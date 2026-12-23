import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_DERIVATIVE_WIDTHS,
  generateWebpDerivative,
  RESIZABLE_MIME_TYPES,
  type DerivativeWidth,
} from "@/lib/tigris-derivatives";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface CachedSketchImage {
  body: Uint8Array;
  contentType: string;
  etag: string;
  expiresAt: number;
}

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 60;
const globalCache = globalThis as unknown as {
  __forensixSketchImgCache?: Map<string, CachedSketchImage>;
};

function getCache() {
  if (!globalCache.__forensixSketchImgCache) {
    globalCache.__forensixSketchImgCache = new Map();
  }
  return globalCache.__forensixSketchImgCache;
}

function setCache(key: string, value: CachedSketchImage) {
  const c = getCache();
  if (c.has(key)) c.delete(key);
  while (c.size >= MAX_ENTRIES) {
    const oldest = c.keys().next().value;
    if (!oldest) break;
    c.delete(oldest);
  }
  if (value.body.byteLength <= 1024 * 1024) {
    c.set(key, value);
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const source = request.nextUrl.searchParams.get("source") === "job" ? "job" : "sketch";
  const rawW = Number.parseInt(request.nextUrl.searchParams.get("w") || "0", 10);
  const width: DerivativeWidth | 0 = ALLOWED_DERIVATIVE_WIDTHS.includes(rawW as DerivativeWidth)
    ? (rawW as DerivativeWidth)
    : 0;

  const cacheKey = `${source}:${id}:${width}`;
  const ifNoneMatch = request.headers.get("if-none-match");
  const cache = getCache();
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    if (ifNoneMatch && ifNoneMatch === hit.etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: hit.etag, "Cache-Control": "private, max-age=3600", Vary: "Cookie" } });
    }
    return new NextResponse(Buffer.from(hit.body), {
      status: 200,
      headers: {
        "Content-Type": hit.contentType,
        "Content-Length": hit.body.byteLength.toString(),
        ETag: hit.etag,
        "Cache-Control": "private, max-age=3600, stale-while-revalidate=86400",
        Vary: "Cookie",
      },
    });
  }

  const row =
    source === "job"
      ? await prisma.generationJob.findUnique({ where: { id }, select: { imageUrl: true } })
      : await prisma.sketch.findUnique({ where: { id }, select: { imageUrl: true } });

  const imageUrl = row?.imageUrl;
  if (!imageUrl) {
    return NextResponse.json({ error: "Sketch not found" }, { status: 404 });
  }

  if (!imageUrl.startsWith("data:")) {
    if (imageUrl.startsWith("/") || imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) {
      return NextResponse.redirect(new URL(imageUrl, request.url));
    }
    const wParam = width > 0 ? `&w=${width}` : "";
    return NextResponse.redirect(new URL(`/api/storage?key=${encodeURIComponent(imageUrl)}${wParam}`, request.url));
  }

  const match = imageUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) {
    return NextResponse.redirect(new URL("/images/sketches/sketch-01.jpg", request.url));
  }

  const originalMime = match[1].toLowerCase();
  const originalBuffer = Buffer.from(match[2], "base64");
  const digest = crypto.createHash("sha1").update(originalBuffer).digest("hex").slice(0, 16);

  let outBytes = new Uint8Array(originalBuffer);
  let outMime = originalMime;
  let etag = `"sk-${digest}"`;

  if (width !== 0 && RESIZABLE_MIME_TYPES.has(originalMime)) {
    const webp = await generateWebpDerivative(originalBuffer, width);
    if (webp) {
      outBytes = new Uint8Array(webp);
      outMime = "image/webp";
      etag = `"sk-${digest}-w${width}"`;
    }
  }

  setCache(cacheKey, { body: outBytes, contentType: outMime, etag, expiresAt: Date.now() + TTL_MS });

  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, max-age=3600", Vary: "Cookie" } });
  }

  return new NextResponse(Buffer.from(outBytes), {
    status: 200,
    headers: {
      "Content-Type": outMime,
      "Content-Length": outBytes.byteLength.toString(),
      ETag: etag,
      "Cache-Control": "private, max-age=3600, stale-while-revalidate=86400",
      Vary: "Cookie",
    },
  });
}
