import {
  canonicalizeUrl,
  DIRECT_URL_KEYS,
} from "@/lib/chat/downloads/download-payload-extractor";
import { parseJsonRecord } from "@/lib/chat/parse-json-record";
import type {
  StripDeletedFileRefsInput,
  StripDeletedFileRefsResult,
  StripDeletedFileRefsTarget,
} from "@/types/lib/chat/strip-deleted-file-refs";

const DELETED_FILE_TOMBSTONE = {
  deleted: true,
  message: "File deleted by user",
} as const;

const URL_KEY_SET = new Set<string>(DIRECT_URL_KEYS);

/**
 * Checks whether a candidate URL matches the canonical target URL.
 *
 * @param candidate - Candidate URL string
 * @param targetCanonical - Canonicalized target URL to match against
 * @returns `true` if the non-data candidate canonicalizes to the target
 */
function isMatchingUrl(candidate: string, targetCanonical: string): boolean {
  if (!candidate || candidate.startsWith("data:")) return false;
  return canonicalizeUrl(candidate) === targetCanonical;
}

/**
 * Replaces Markdown links and bare URLs matching the deleted file with tombstones.
 *
 * @param text - Plain text or Markdown string to scrub
 * @param targetCanonical - Canonicalized URL of the deleted file
 * @returns Updated text and whether any replacement occurred
 */
function replaceUrlsInText(
  text: string,
  targetCanonical: string,
): { text: string; changed: boolean } {
  let changed = false;

  const afterMarkdown = text.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (match, label: string, url: string) => {
      if (!isMatchingUrl(url, targetCanonical)) return match;
      changed = true;
      return `${label} (deleted)`;
    },
  );

  const afterBare = afterMarkdown.replace(
    /(https?:\/\/[^\s"')<]+|\/[^\s"')<]+)/g,
    (match) => {
      const stripped = match.replace(/[.,;:!?]+$/, "");
      const trailing = match.slice(stripped.length);
      if (!isMatchingUrl(stripped, targetCanonical)) return match;
      changed = true;
      return `[deleted]${trailing}`;
    },
  );

  return { text: afterBare, changed };
}

/**
 * Checks whether a record carries a matching `attachmentId` field.
 *
 * @param record - Parsed object payload to inspect
 * @param attachmentId - Target attachment ID to match
 * @returns `true` if the record's trimmed `attachmentId` equals the target
 */
function matchesAttachmentId(
  record: Record<string, unknown>,
  attachmentId?: string,
): boolean {
  return Boolean(
    attachmentId &&
      typeof record.attachmentId === "string" &&
      record.attachmentId.trim() === attachmentId,
  );
}

/**
 * Recursively strips references to a deleted attachment or URL from a payload.
 *
 * @param payload - Arbitrary JSON-like or string payload
 * @param attachmentId - Optional deleted attachment ID
 * @param targetCanonical - Optional canonical URL of the deleted file
 * @returns Scrubbed value and whether any change was made
 */
function stripFromPayload(
  payload: unknown,
  attachmentId?: string,
  targetCanonical?: string,
): { value: unknown; changed: boolean } {
  if (payload === null || payload === undefined) {
    return { value: payload, changed: false };
  }

  if (typeof payload === "string") {
    try {
      const parsed: unknown = JSON.parse(payload);
      if (parsed && typeof parsed === "object") {
        const inner = stripFromPayload(parsed, attachmentId, targetCanonical);
        return inner.changed
          ? { value: JSON.stringify(inner.value), changed: true }
          : { value: payload, changed: false };
      }
    } catch {
      // Not JSON — fall through to plain-text URL scrubbing
    }
    if (!targetCanonical) return { value: payload, changed: false };
    const replaced = replaceUrlsInText(payload, targetCanonical);
    return { value: replaced.text, changed: replaced.changed };
  }

  if (Array.isArray(payload)) {
    let changed = false;
    const next = payload.map((item) => {
      const res = stripFromPayload(item, attachmentId, targetCanonical);
      if (res.changed) changed = true;
      return res.value;
    });
    return { value: changed ? next : payload, changed };
  }

  if (typeof payload !== "object") {
    return { value: payload, changed: false };
  }

  const record = payload as Record<string, unknown>;
  if (matchesAttachmentId(record, attachmentId)) {
    return { value: { ...DELETED_FILE_TOMBSTONE }, changed: true };
  }

  let changed = false;
  const next: Record<string, unknown> = { ...record };
  for (const [key, val] of Object.entries(record)) {
    if (
      targetCanonical &&
      URL_KEY_SET.has(key) &&
      typeof val === "string" &&
      isMatchingUrl(val, targetCanonical)
    ) {
      changed = true;
      next[key] = "[deleted]";
      continue;
    }
    const res = stripFromPayload(val, attachmentId, targetCanonical);
    if (res.changed) {
      changed = true;
      next[key] = res.value;
    }
  }
  return { value: changed ? next : payload, changed };
}

/**
 * Redacts references to a deleted attachment or external asset URL from a
 * message's persisted `metadata.toolResults` payloads and markdown `content`.
 * Preserves `toolCallId`, `toolName`, and `serverName` entries so AI SDK v7
 * tool-call / tool-result symmetry remains intact.
 *
 * @param input - Existing serialized metadata and message content.
 * @param target - Attachment ID and/or canonicalizable URL to strip.
 * @returns Updated metadata/content strings and change flags.
 * @author Maruf Bepary
 */
export function stripDeletedFileRefs(
  input: StripDeletedFileRefsInput,
  target: StripDeletedFileRefsTarget,
): StripDeletedFileRefsResult {
  const attachmentId = target.attachmentId?.trim() || undefined;
  const rawUrl = target.url?.trim() || undefined;
  const targetCanonical =
    rawUrl && !rawUrl.startsWith("data:") ? canonicalizeUrl(rawUrl) : undefined;

  if (!attachmentId && !targetCanonical) {
    return {
      metadata: input.metadata,
      content: input.content,
      metadataChanged: false,
      contentChanged: false,
    };
  }

  let nextMetadata = input.metadata;
  let metadataChanged = false;
  const meta = parseJsonRecord(input.metadata);
  if (meta && Array.isArray(meta.toolResults)) {
    const nextToolResults = meta.toolResults.map((tr) => {
      if (!tr || typeof tr !== "object") return tr;
      const trRec = tr as Record<string, unknown>;
      const scrubbed = stripFromPayload(
        trRec.result,
        attachmentId,
        targetCanonical,
      );
      if (!scrubbed.changed) return tr;
      metadataChanged = true;
      return { ...trRec, result: scrubbed.value };
    });
    if (metadataChanged) {
      nextMetadata = JSON.stringify({ ...meta, toolResults: nextToolResults });
    }
  }

  let nextContent = input.content;
  let contentChanged = false;
  if (input.content && targetCanonical) {
    const replaced = replaceUrlsInText(input.content, targetCanonical);
    if (replaced.changed) {
      nextContent = replaced.text;
      contentChanged = true;
    }
  }

  return {
    metadata: nextMetadata,
    content: nextContent,
    metadataChanged,
    contentChanged,
  };
}
