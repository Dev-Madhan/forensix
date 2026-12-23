/**
 * Server-side binary image validation helpers for Tigris uploads.
 * Validates base64 payloads, size limits, and actual magic bytes so invalid or
 * oversized data URIs are never stored in Neon PostgreSQL or Tigris.
 */

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ValidatedImagePayload {
  buffer: Buffer;
  mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/svg+xml";
  ext: "png" | "jpg" | "webp" | "gif" | "svg";
  size: number;
}

export function detectImageMimeFromBytes(
  buffer: Buffer
): { mimeType: ValidatedImagePayload["mimeType"]; ext: ValidatedImagePayload["ext"] } | null {
  if (buffer.byteLength >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return { mimeType: "image/png", ext: "png" };
    }
  }
  if (buffer.byteLength >= 3) {
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { mimeType: "image/jpeg", ext: "jpg" };
    }
    // GIF: GIF87a / GIF89a
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
      return { mimeType: "image/gif", ext: "gif" };
    }
  }
  if (buffer.byteLength >= 12) {
    // WebP: RIFF....WEBP
    if (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return { mimeType: "image/webp", ext: "webp" };
    }
  }
  // SVG (procedural forensic fallback output)
  const head = buffer.subarray(0, Math.min(512, buffer.byteLength)).toString("utf8").trimStart();
  if ((head.startsWith("<svg") || head.startsWith("<?xml")) && head.includes("<svg")) {
    return { mimeType: "image/svg+xml", ext: "svg" };
  }
  return null;
}

export function validateImageBuffer(
  buffer: Buffer,
  maxBytes: number = MAX_IMAGE_UPLOAD_BYTES
): ValidatedImagePayload {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error("Image payload is empty.");
  }
  if (buffer.byteLength > maxBytes) {
    throw new Error(
      `Image payload exceeds maximum allowed size of ${Math.round(maxBytes / 1048576)} MB.`
    );
  }
  const detected = detectImageMimeFromBytes(buffer);
  if (!detected) {
    throw new Error("Unsupported or corrupted image format (magic bytes validation failed).");
  }
  return {
    buffer,
    mimeType: detected.mimeType,
    ext: detected.ext,
    size: buffer.byteLength,
  };
}

export function decodeAndValidateDataUri(
  input: string,
  maxBytes: number = MAX_IMAGE_UPLOAD_BYTES
): ValidatedImagePayload {
  const trimmed = input.trim();

  // UTF-8 inline SVG data URI
  if (trimmed.startsWith("data:image/svg+xml;utf8,") || trimmed.startsWith("data:image/svg+xml,")) {
    const rawSvg = trimmed.replace(/^data:image\/svg\+xml(;utf8)?,/, "");
    const decoded = rawSvg.includes("%") ? decodeURIComponent(rawSvg) : rawSvg;
    return validateImageBuffer(Buffer.from(decoded, "utf8"), maxBytes);
  }

  const base64Match = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/);
  const base64Body = base64Match ? base64Match[2] : trimmed;
  if (!base64Body || !/^[A-Za-z0-9+/=\s]+$/.test(base64Body)) {
    throw new Error("Invalid Base64 image encoding.");
  }
  const buffer = Buffer.from(base64Body, "base64");
  return validateImageBuffer(buffer, maxBytes);
}
