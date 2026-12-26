import { MAX_SPREADSHEET_SIZE_BYTES } from "@/config/attachments";
import { normaliseToolPayload } from "@/lib/workflows/normalise-tool-payload";
import type { BinaryFilePayloadResult } from "@/types/lib/attachments/file-payload-extractor";

const BASE64_KEYS = [
  "file_content",
  "fileContent",
  "content_base64",
  "contentBase64",
  "base64",
  "file_data",
  "fileData",
  "blob",
] as const;

const FILENAME_DIRECT_KEYS = ["filename", "fileName", "file_name"] as const;

const FILENAME_PATH_KEYS = ["file_path"] as const;

const MIME_KEYS = ["mimeType", "contentType", "mime_type"] as const;

const STANDARD_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const URL_SAFE_BASE64_RE = /^[A-Za-z0-9-_]+={0,2}$/;
const KEBAB_SLUG_RE = /^[a-z-]+$/;
const MIN_BASE64_LENGTH = 20;
const MAX_BASE64_LENGTH =
  Math.ceil((MAX_SPREADSHEET_SIZE_BYTES * 4) / 3) + 1024;

/**
 * Strips whitespace from a candidate string and validates it as standard or
 * URL-safe base64 within the maximum spreadsheet size bound.
 */
function cleanBase64(
  raw: string,
): { base64: string; encoding: "base64" | "base64url" } | "oversized" | null {
  if (raw.length < MIN_BASE64_LENGTH) return null;
  if (raw.length > MAX_BASE64_LENGTH) return "oversized";
  const clean = raw.replace(/[\r\n\s]/g, "");
  if (clean.length < MIN_BASE64_LENGTH || clean.length % 4 === 1) return null;
  if (clean.includes("=") && clean.length % 4 !== 0) return null;
  if (KEBAB_SLUG_RE.test(clean)) return null;

  if (STANDARD_BASE64_RE.test(clean)) {
    return { base64: clean, encoding: "base64" };
  }
  if (URL_SAFE_BASE64_RE.test(clean)) {
    return { base64: clean, encoding: "base64url" };
  }
  return null;
}

/**
 * Returns the trailing path segment of a POSIX or Windows file path.
 */
function extractBasename(rawPath: string): string | undefined {
  const segments = rawPath.trim().replace(/\\/g, "/").split("/");
  const last = segments[segments.length - 1]?.trim();
  return last || undefined;
}

/**
 * Returns the first non-empty trimmed string value found among `keys`.
 */
function findString(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Extracts a filename from direct name keys or path keys on a record.
 */
function findFilename(
  record: Record<string, unknown> | undefined,
): string | undefined {
  const direct = findString(record, FILENAME_DIRECT_KEYS);
  if (direct) return extractBasename(direct);
  const path = findString(record, FILENAME_PATH_KEYS);
  return path ? extractBasename(path) : undefined;
}

/**
 * Checks whether a record or its tool arguments contain MIME or filename hints
 * that indicate a generic `data` field holds a binary file payload.
 */
function hasFileIndications(
  record: Record<string, unknown>,
  argsRecord: Record<string, unknown> | undefined,
): boolean {
  return Boolean(
    findString(record, MIME_KEYS) ||
      findFilename(record) ||
      findFilename(argsRecord),
  );
}

/**
 * Attempts to extract a base64 binary file payload from a single object record.
 */
function extractFromRecord(
  record: Record<string, unknown>,
  parentRecord: Record<string, unknown> | undefined,
  argsRecord: Record<string, unknown> | undefined,
): BinaryFilePayloadResult | null {
  const filename =
    findFilename(record) ??
    findFilename(parentRecord) ??
    findFilename(argsRecord);
  const mimeType = findString(record, MIME_KEYS);

  for (const key of BASE64_KEYS) {
    const val = record[key];
    if (typeof val === "string") {
      const decoded = cleanBase64(val);
      if (decoded === "oversized") return { kind: "oversized", filename };
      if (decoded) return { kind: "file", ...decoded, filename, mimeType };
    }
  }

  if (
    typeof record.data === "string" &&
    hasFileIndications(record, argsRecord)
  ) {
    const decoded = cleanBase64(record.data);
    if (decoded === "oversized") return { kind: "oversized", filename };
    if (decoded) return { kind: "file", ...decoded, filename, mimeType };
  }

  return null;
}

/**
 * Searches MCP `content` array blocks for embedded binary file payloads.
 */
function extractFromMcpContent(
  record: Record<string, unknown>,
  argsRecord: Record<string, unknown> | undefined,
): BinaryFilePayloadResult | null {
  if (!Array.isArray(record.content)) return null;

  for (const item of record.content) {
    if (!item || typeof item !== "object") continue;
    const block = item as Record<string, unknown>;

    if (block.type === "text" && typeof block.text === "string") {
      const nested = extractBinaryFilePayload(block.text, argsRecord);
      if (nested) return nested;
      continue;
    }

    if (block.type === "image" && typeof block.data === "string") {
      const filename = findFilename(record) ?? findFilename(argsRecord);
      const decoded = cleanBase64(block.data);
      if (decoded === "oversized") return { kind: "oversized", filename };
      if (decoded) {
        return {
          kind: "file",
          ...decoded,
          filename,
          mimeType: findString(block, MIME_KEYS) ?? "image/png",
        };
      }
      continue;
    }

    if (
      block.type === "resource" &&
      block.resource &&
      typeof block.resource === "object"
    ) {
      const nested = extractFromRecord(
        block.resource as Record<string, unknown>,
        record,
        argsRecord,
      );
      if (nested) return nested;
    }
  }

  return null;
}

/**
 * Extracts a single base64 binary file payload from an MCP or tool result.
 * Does not extract HTTP URLs; external links stay in download-payload-extractor.
 *
 * @param payload - Raw tool result object or JSON string
 * @param toolArgs - Optional tool invocation arguments for fallback filename/indications
 * @returns Normalized base64 payload, oversized marker, or null
 */
export function extractBinaryFilePayload(
  payload: unknown,
  toolArgs?: unknown,
): BinaryFilePayloadResult | null {
  const normalised = normaliseToolPayload(payload);
  if (!normalised || typeof normalised !== "object") return null;

  const record = normalised as Record<string, unknown>;
  const argsRecord =
    toolArgs && typeof toolArgs === "object"
      ? (toolArgs as Record<string, unknown>)
      : undefined;

  const direct = extractFromRecord(record, undefined, argsRecord);
  if (direct) return direct;

  if (
    record.structuredContent &&
    typeof record.structuredContent === "object"
  ) {
    const structured = extractFromRecord(
      record.structuredContent as Record<string, unknown>,
      record,
      argsRecord,
    );
    if (structured) return structured;
  }

  return extractFromMcpContent(record, argsRecord);
}
