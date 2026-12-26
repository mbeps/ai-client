import { parsePersistedToolFileRef } from "@/lib/attachments/parse-persisted-tool-file-ref";
import {
  isEligibleDirectUrl,
  isStorageUrl,
} from "@/lib/chat/downloads/download-eligibility";
import {
  EXTENSION_MIME_MAP,
  getExtension,
} from "@/lib/chat/downloads/download-type-inference";
import { extractFilenameFromUrl } from "@/lib/utils/download-file";
import type {
  ExtractedPayloadItem,
  PayloadContext,
} from "@/types/lib/chat/downloads/download-payload-extractor";

const TITLE_DIRECT_KEYS = [
  "filename",
  "fileName",
  "file_name",
  "name",
  "title",
] as const;
const TITLE_PATH_KEYS = ["file_path", "filePath", "path"] as const;
const SIZE_KEYS = [
  "size_bytes",
  "sizeBytes",
  "file_size",
  "fileSize",
  "size",
  "byte_count",
  "byteCount",
] as const;
export const DIRECT_URL_KEYS = [
  "download_url",
  "downloadUrl",
  "file_url",
  "fileUrl",
  "url",
  "link",
  "href",
  "uri",
] as const;

/**
 * Strips query strings and fragments so signed URLs match their base asset.
 * // ponytail: collapses distinct query-keyed downloads (e.g. ?id=1 vs ?id=2);
 * // upgrade to allowlisted signature param stripping if a provider uses ID queries.
 */
export function canonicalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return url.split(/[?#]/)[0];
  }
}

/**
 * Extracts a candidate display title or basename from direct title or path keys on a record.
 */
function findTitleInRecord(rec?: Record<string, unknown>): string | undefined {
  if (!rec) return undefined;
  for (const k of TITLE_DIRECT_KEYS) {
    const val = rec[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  for (const k of TITLE_PATH_KEYS) {
    const val = rec[k];
    if (typeof val === "string" && val.trim()) {
      return extractFilenameFromUrl(val).trim();
    }
  }
  return undefined;
}

/**
 * Resolves a display title from a tool result record, falling back to tool arguments.
 */
function extractTitleCandidate(
  record: Record<string, unknown>,
  toolArgs?: unknown,
): string | undefined {
  const argsRecord =
    typeof toolArgs === "object" && toolArgs !== null
      ? (toolArgs as Record<string, unknown>)
      : undefined;
  return findTitleInRecord(record) ?? findTitleInRecord(argsRecord);
}

/**
 * Returns the first positive numeric file size found among `SIZE_KEYS`.
 */
function extractSizeCandidate(
  record: Record<string, unknown>,
): number | undefined {
  for (const k of SIZE_KEYS) {
    if (typeof record[k] === "number" && (record[k] as number) > 0) {
      return record[k] as number;
    }
  }
  return undefined;
}

/**
 * Resolves a MIME type from record fields or the file extension map.
 */
function extractMimeCandidate(
  record: Record<string, unknown>,
  extension?: string,
): string | undefined {
  if (typeof record.mimeType === "string" && record.mimeType)
    return record.mimeType;
  if (typeof record.contentType === "string" && record.contentType)
    return record.contentType;
  if (typeof record.mime_type === "string" && record.mime_type)
    return record.mime_type;
  if (extension && EXTENSION_MIME_MAP[extension.toLowerCase()]) {
    return EXTENSION_MIME_MAP[extension.toLowerCase()];
  }
  return undefined;
}

/**
 * Extracts an S3-persisted tool file reference item if `record` matches that format.
 */
function extractPersistedFileRefItem(
  record: Record<string, unknown>,
): ExtractedPayloadItem | null {
  const parsed = parsePersistedToolFileRef(record);
  if (!parsed) return null;

  const title = findTitleInRecord(parsed);
  const ext = getExtension(title || "");
  return {
    attachmentId: parsed.attachmentId,
    url: "",
    title,
    size: extractSizeCandidate(parsed),
    mimeType: extractMimeCandidate(parsed, ext),
  };
}

/**
 * Extracts an eligible direct download URL item from `record`.
 */
function extractDirectUrlItem(
  record: Record<string, unknown>,
  ctx: PayloadContext,
): ExtractedPayloadItem | null {
  const titleCandidate = extractTitleCandidate(record, ctx.toolArgs);
  for (const key of DIRECT_URL_KEYS) {
    const val = record[key];
    if (
      typeof val === "string" &&
      isEligibleDirectUrl(
        key,
        val,
        record,
        ctx.toolName,
        ctx.serverName,
        titleCandidate,
      )
    ) {
      const ext = getExtension(titleCandidate || val);
      return {
        url: val,
        title: titleCandidate,
        size: extractSizeCandidate(record),
        mimeType: extractMimeCandidate(record, ext),
      };
    }
  }
  return null;
}

/**
 * Recursively extracts downloadable items from MCP `content` text/resource blocks.
 */
function extractMcpContentItems(
  record: Record<string, unknown>,
  ctx: PayloadContext,
): ExtractedPayloadItem[] {
  if (!Array.isArray(record.content)) return [];
  const discovered: ExtractedPayloadItem[] = [];

  for (const item of record.content) {
    if (!item || typeof item !== "object") continue;
    const cItem = item as Record<string, unknown>;
    if (cItem.type === "text" && typeof cItem.text === "string") {
      discovered.push(...extractFromPayload(cItem.text, ctx));
    } else if (
      cItem.type === "resource" &&
      typeof cItem.resource === "object" &&
      cItem.resource !== null
    ) {
      discovered.push(...extractFromPayload(cItem.resource, ctx));
    }
  }

  return discovered;
}

/**
 * Recursively extracts downloadable items from nested container fields (`structuredContent`, `file`, `files`, `downloads`, `urls`).
 */
function extractNestedContainerItems(
  record: Record<string, unknown>,
  ctx: PayloadContext,
): ExtractedPayloadItem[] {
  const discovered: ExtractedPayloadItem[] = [];
  if (
    typeof record.structuredContent === "object" &&
    record.structuredContent !== null
  ) {
    discovered.push(...extractFromPayload(record.structuredContent, ctx));
  }
  if (typeof record.file === "object" && record.file !== null) {
    discovered.push(...extractFromPayload(record.file, ctx));
  }
  for (const listKey of ["files", "downloads", "urls"] as const) {
    const list = record[listKey];
    if (Array.isArray(list)) {
      discovered.push(...extractFromPayload(list, ctx));
    }
  }
  return discovered;
}

/**
 * Scans plain text for storage URLs and returns them as downloadable items.
 */
function extractUrlsFromPlainText(text: string): ExtractedPayloadItem[] {
  const discovered: ExtractedPayloadItem[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s"')]+/g)) {
    if (isStorageUrl(m[0])) {
      discovered.push({ url: m[0] });
    }
  }
  return discovered;
}

/**
 * Inspects any tool result payload and discovers eligible downloadable items
 * (S3-persisted file references or external hosted/storage URLs).
 *
 * @param payload - Tool result payload (object, array, JSON string, or plain text)
 * @param ctx - Tool name, optional server name, and invocation arguments
 * @returns List of extracted download items
 * @author Maruf Bepary
 */
export function extractFromPayload(
  payload: unknown,
  ctx: PayloadContext,
): ExtractedPayloadItem[] {
  if (!payload) return [];

  let parsed: unknown = payload;
  if (typeof payload === "string") {
    try {
      parsed = JSON.parse(payload);
    } catch {
      return extractUrlsFromPlainText(payload);
    }
  }

  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => extractFromPayload(item, ctx));
  }

  if (typeof parsed === "object" && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    const persistedItem = extractPersistedFileRefItem(record);
    const directItem = persistedItem ? null : extractDirectUrlItem(record, ctx);
    return [
      ...(persistedItem ? [persistedItem] : []),
      ...(directItem ? [directItem] : []),
      ...extractMcpContentItems(record, ctx),
      ...extractNestedContainerItems(record, ctx),
    ];
  }

  return [];
}
