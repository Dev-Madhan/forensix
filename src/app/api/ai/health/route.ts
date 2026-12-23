import { NextResponse } from "next/server";
import { aiFetch, AIServiceError } from "@/features/sketches/services/client";

export const maxDuration = 6;
export const dynamic = "force-dynamic";

interface CachedHealth {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
  expiresAt: number;
}

const HEALTH_CACHE_TTL_MS = 15_000;
const HEALTH_TIMEOUT_MS = 2_500;

const globalHealthCache = globalThis as unknown as {
  __forensixAiHealthCache?: CachedHealth;
};

/**
 * Non-blocking, short-cached AI microservice health check.
 * Bounded timeout (2.5s) prevents offline ngrok/GPU workers from stalling tabs
 * or polluting unrelated application modules.
 */
export async function GET() {
  const configured = Boolean(process.env.AI_SERVICE_URL?.trim());
  if (!configured) {
    return NextResponse.json(
      {
        status: "unavailable",
        configured: false,
        error: {
          code: "NOT_CONFIGURED",
          message: "AI_SERVICE_URL is not configured. Procedural synthesis fallback remains available.",
        },
      },
      { status: 503, headers: { "Cache-Control": "private, max-age=15" } }
    );
  }

  const cached = globalHealthCache.__forensixAiHealthCache;
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.body, {
      status: cached.status,
      headers: { "Cache-Control": "private, max-age=10" },
    });
  }

  try {
    const health = await aiFetch<{ status: string; service?: string }>(
      "/api/v1/health",
      { method: "GET", timeoutMs: HEALTH_TIMEOUT_MS }
    );
    const body = { ...health, configured: true };
    globalHealthCache.__forensixAiHealthCache = {
      ok: true,
      status: 200,
      body,
      expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
    };
    return NextResponse.json(body, {
      status: 200,
      headers: { "Cache-Control": "private, max-age=10" },
    });
  } catch (error: unknown) {
    const isAiErr = error instanceof AIServiceError;
    const status = isAiErr && error.status === 504 ? 504 : 503;
    const code = isAiErr ? error.code : "SERVICE_UNAVAILABLE";
    const message = isAiErr
      ? error.message
      : "AI microservice is unreachable. Start the local GPU worker and tunnel to enable diffusion synthesis.";

    const body = {
      status: "unavailable",
      configured: true,
      fallback: "procedural_svg_synthesis",
      error: { code, message },
    };
    globalHealthCache.__forensixAiHealthCache = {
      ok: false,
      status,
      body,
      expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
    };
    return NextResponse.json(body, {
      status,
      headers: { "Cache-Control": "private, max-age=10" },
    });
  }
}
