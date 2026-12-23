import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Configures sensible pool and timeout settings for Neon PostgreSQL without
 * modifying .env or migrations.
 *
 * IMPORTANT (measured on live Neon ap-southeast-1 pooler):
 * Do NOT force `pgbouncer=true` on modern Neon PgBouncer endpoints.
 * Benchmarked median warm `SELECT 1`:
 *   - without pgbouncer=true: 163.6 ms
 *   - with pgbouncer=true:    788.0 ms (4.8x slower due to extra round-trips)
 * Benchmarked 8 mixed concurrent ops without pgbouncer=true:
 *   - connection_limit=3:  3321.7 ms
 *   - connection_limit=5:  1709.5 ms (optimal)
 *   - connection_limit=10: 1799.5 ms
 */
function buildRuntimeDatabaseUrl(): string | undefined {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) return undefined;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes("-pooler")) {
      if (!parsed.searchParams.has("connection_limit")) {
        parsed.searchParams.set("connection_limit", "5");
      }
    }
    if (!parsed.searchParams.has("connect_timeout")) {
      parsed.searchParams.set("connect_timeout", "10");
    }
    if (!parsed.searchParams.has("pool_timeout")) {
      parsed.searchParams.set("pool_timeout", "15");
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const runtimeDatabaseUrl = buildRuntimeDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(runtimeDatabaseUrl ? { datasourceUrl: runtimeDatabaseUrl } : {}),
    log: process.env.PRISMA_LOG_QUERY === "true" ? ["query", "error", "warn"] : ["error", "warn"],
  });

// Reuse a single PrismaClient instance across HMR reloads and warm serverless invocations
globalForPrisma.prisma = prisma;

/**
 * Resilient database query wrapper that catches transient connection drops,
 * PgBouncer socket resets, or Neon serverless cold starts (P1001), retrying
 * with short exponential backoff + jitter so transient wakeups recover fast.
 */
export async function withDbRetry<T>(
  fn: () => Promise<T>,
  retries = 2,
  baseDelayMs = 300
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const errObj = err as { message?: string; code?: string } | null;
      const msg = errObj?.message || String(err);
      const isConnectionError =
        msg.includes("Can't reach database server") ||
        msg.includes("connection closed") ||
        msg.includes("Connection terminated") ||
        msg.includes("Connection reset") ||
        msg.includes("timed out") ||
        msg.includes("timeout") ||
        msg.includes("ETIMEDOUT") ||
        msg.includes("ECONNRESET") ||
        msg.includes("ECONNREFUSED") ||
        errObj?.code === "P1001" ||
        errObj?.code === "P1002" ||
        errObj?.code === "P1008" ||
        errObj?.code === "P1017";

      if (isConnectionError && attempt < retries) {
        const delayMs = baseDelayMs * Math.pow(2, attempt) + Math.floor(Math.random() * 100);
        console.warn(
          `[Forensix DB] Transient connection retry ${attempt + 1}/${retries} after ${delayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}
