/**
 * Extracts the raw Tigris storage key from any raw key, Tigris S3 URL, or storage API route.
 * Returns null if the URL is a local static path (/images/...) or external 3rd party URL.
 */
export function extractTigrisStorageKey(urlOrKey: string | null | undefined): string | null {
  if (!urlOrKey || typeof urlOrKey !== "string") return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed) return null;

  // 1. If it's already an /api/storage?key=... URL
  if (trimmed.startsWith("/api/storage")) {
    try {
      const parsed = new URL(trimmed, "http://localhost");
      const key = parsed.searchParams.get("key");
      return key ? decodeURIComponent(key).replace(/^\/+/, "") : null;
    } catch {
      return null;
    }
  }

  // 2. If it's an HTTP/HTTPS URL
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();

      if (host.includes("tigris.dev")) {
        let path = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
        const bucketName = process.env.TIGRIS_BUCKET_NAME || "forensix-evidence";
        if (path.startsWith(`${bucketName}/`)) {
          path = path.slice(bucketName.length + 1);
        } else if (path.startsWith("forensix-evidence/")) {
          path = path.slice("forensix-evidence/".length);
        }
        return path || null;
      }

      return null;
    } catch {
      return null;
    }
  }

  // 3. Local static asset or data URI
  if (trimmed.startsWith("/") || trimmed.startsWith("data:")) {
    return null;
  }

  // 4. Raw storage key
  return trimmed.replace(/^\/+/, "");
}

export interface StorageUrlOptions {
  /**
   * Optional derivative preview width (e.g. 64, 128, 256, 512, 1024).
   * Requests a WebP preview derivative from /api/storage without altering
   * the original forensic file stored in Tigris.
   */
  width?: 64 | 128 | 256 | 512 | 1024;
}

/**
 * Ensures an image or asset URL is safe for browser and Next.js Image rendering.
 * - Extracts Tigris S3 storage keys and routes them through the authenticated /api/storage endpoint.
 * - Optionally appends `&w=<width>` to request lightweight WebP preview derivatives for cards/avatars.
 * - Passes through static public paths (/images/...) and non-Tigris absolute URLs as-is.
 */
export function getSafeStorageUrl(
  urlOrKey: string | null | undefined,
  fallback: string | null = "/images/suspects/arun-prakash.jpg",
  options?: StorageUrlOptions
): string | null {
  if (!urlOrKey || typeof urlOrKey !== "string") {
    return fallback;
  }
  const trimmed = urlOrKey.trim();
  if (!trimmed) {
    return fallback;
  }

  const tigrisKey = extractTigrisStorageKey(trimmed);
  if (tigrisKey) {
    const widthParam = options?.width ? `&w=${options.width}` : "";
    return `/api/storage?key=${encodeURIComponent(tigrisKey)}${widthParam}`;
  }

  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  return fallback;
}
