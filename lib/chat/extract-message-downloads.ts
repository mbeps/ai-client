import {
  collectUnmodifiedStagedPaths,
  isExcludedDownloadTool,
  isStorageUrl,
  isToolErrorResult,
  isUnmodifiedStagedDownload,
} from "@/lib/chat/downloads/download-eligibility";
import {
  canonicalizeUrl,
  extractFromPayload,
} from "@/lib/chat/downloads/download-payload-extractor";
import {
  getExtension,
  inferDownloadType,
} from "@/lib/chat/downloads/download-type-inference";
import { parseJsonRecord } from "@/lib/chat/parse-json-record";
import { extractFilenameFromUrl } from "@/lib/utils/download-file";
import type { DownloadItem } from "@/types/download/download-item";
import type { MessageDownloadTarget } from "@/types/lib/chat/extract-message-downloads";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Callback invoked for each discovered downloadable file item.
 */
type RegisterDownloadFn = (
  url: string,
  rawTitle?: string,
  source?: string,
  size?: number,
  mimeType?: string,
  attachmentId?: string,
) => void;

/**
 * Resolves the MCP server name from a tool entry or its result `_meta.serverInfo`.
 */
function resolveMcpServerName(
  tr: { serverName?: unknown },
  raw: unknown,
): string | undefined {
  const rawRec = raw as
    | {
        _meta?: Record<string, { name?: string }>;
        structuredContent?: { _meta?: Record<string, { name?: string }> };
      }
    | null
    | undefined;
  return (
    (typeof tr?.serverName === "string" ? tr.serverName : undefined) ||
    rawRec?._meta?.["io.modelcontextprotocol/serverInfo"]?.name ||
    rawRec?.structuredContent?._meta?.["io.modelcontextprotocol/serverInfo"]
      ?.name
  );
}

/**
 * Filters a single tool output for eligibility and registers discovered downloads.
 */
function processToolOutput(
  toolName: string,
  raw: unknown,
  toolArgs: unknown,
  serverName: string | undefined,
  unmodifiedStagedPaths: Set<string>,
  registerItem: RegisterDownloadFn,
): void {
  if (!raw || isToolErrorResult(raw)) return;
  if (isExcludedDownloadTool(toolName, serverName)) return;
  if (
    isUnmodifiedStagedDownload(toolName, toolArgs, unmodifiedStagedPaths) ||
    isUnmodifiedStagedDownload(toolName, raw, unmodifiedStagedPaths)
  ) {
    return;
  }

  const sourceName = serverName || toolName;
  const extracted = extractFromPayload(raw, {
    toolName,
    serverName,
    toolArgs,
  });
  for (const item of extracted) {
    registerItem(
      item.url,
      item.title,
      sourceName,
      item.size,
      item.mimeType,
      item.attachmentId,
    );
  }
}

/**
 * Extracts downloadable items from persisted assistant message `toolResults` metadata.
 */
function extractDownloadsFromPersistedMetadata(
  metadata: unknown,
  registerItem: RegisterDownloadFn,
): void {
  const meta = parseJsonRecord(metadata);
  if (!meta || !Array.isArray(meta.toolResults)) return;

  const toolCallsList = Array.isArray(meta.toolCalls) ? meta.toolCalls : [];
  const unmodifiedStaged = collectUnmodifiedStagedPaths(
    toolCallsList,
    meta.toolResults,
  );

  for (const tr of meta.toolResults) {
    if (!tr || typeof tr !== "object") continue;
    const trRec = tr as Record<string, unknown>;
    const toolName =
      (typeof trRec.toolName === "string" && trRec.toolName) || "tool";
    const matchingCall = (toolCallsList as Array<Record<string, unknown>>).find(
      (c) => c?.toolCallId === trRec.toolCallId,
    );
    const serverName = resolveMcpServerName(trRec, trRec.result);
    processToolOutput(
      toolName,
      trRec.result,
      matchingCall?.args,
      serverName,
      unmodifiedStaged,
      registerItem,
    );
  }
}

/**
 * Extracts downloadable items from active in-flight `ToolCallState` entries.
 */
function extractDownloadsFromActiveTools(
  activeToolCalls: ToolCallState[] | undefined,
  registerItem: RegisterDownloadFn,
): void {
  if (!activeToolCalls || activeToolCalls.length === 0) return;

  const unmodifiedStaged = collectUnmodifiedStagedPaths(
    activeToolCalls,
    activeToolCalls,
  );

  for (const tc of activeToolCalls) {
    if (!tc.result) continue;
    const serverName = resolveMcpServerName(tc, tc.result);
    processToolOutput(
      tc.toolName,
      tc.result,
      tc.args,
      serverName,
      unmodifiedStaged,
      registerItem,
    );
  }
}

/**
 * Extracts storage URLs linked or embedded directly in assistant markdown content.
 */
function extractDownloadsFromMarkdown(
  content: string | undefined,
  registerItem: RegisterDownloadFn,
): void {
  if (!content) return;
  for (const match of content.matchAll(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
  )) {
    if (isStorageUrl(match[2])) {
      registerItem(match[2], match[1], "Storage");
    }
  }
  for (const match of content.matchAll(/(?<!\()(https?:\/\/[^\s"')<]+)/g)) {
    if (isStorageUrl(match[1])) {
      registerItem(match[1], undefined, "Storage");
    }
  }
}

/**
 * Schema-agnostic extractor for downloadable materials in an assistant message.
 * Inspects S3-persisted file references and hosted storage links, normalizing
 * eligible findings into structured `DownloadItem` records.
 *
 * @param message - The chat message to inspect.
 * @param activeToolCalls - In-flight tool calls for streaming responses.
 * @returns Array of deduplicated `DownloadItem` objects.
 * @author Maruf Bepary
 */
export function extractMessageDownloads(
  message: MessageDownloadTarget,
  activeToolCalls?: ToolCallState[],
): DownloadItem[] {
  if (message.role === "user") {
    return [];
  }

  const items: DownloadItem[] = [];
  const seenAttachmentIds = new Set<string>();
  const seenCanonicalUrls = new Set<string>();

  const registerItem: RegisterDownloadFn = (
    url,
    rawTitle,
    source,
    size,
    mimeType,
    attachmentId,
  ) => {
    if (attachmentId) {
      if (seenAttachmentIds.has(attachmentId)) return;
      seenAttachmentIds.add(attachmentId);
    } else {
      const canonical = canonicalizeUrl(url);
      if (seenCanonicalUrls.has(canonical)) return;
      seenCanonicalUrls.add(canonical);
    }

    const trimmedTitle = rawTitle?.trim();
    let title: string;
    if (trimmedTitle && !/^(?:download|link|here|file)$/i.test(trimmedTitle)) {
      title = trimmedTitle;
    } else if (attachmentId) {
      title = trimmedTitle || "download";
    } else {
      title = extractFilenameFromUrl(url);
    }

    const extension = getExtension(title) || getExtension(url);
    const type = inferDownloadType(extension, mimeType);

    items.push({
      id: `${message.id}-dl-${items.length}`,
      title,
      url,
      type,
      extension,
      size,
      source,
      mimeType,
      createdAt: message.createdAt,
      messageId: message.id,
      ...(attachmentId ? { attachmentId } : {}),
      origin: "agent",
    });
  };

  extractDownloadsFromPersistedMetadata(message.metadata, registerItem);
  extractDownloadsFromActiveTools(activeToolCalls, registerItem);
  extractDownloadsFromMarkdown(message.content, registerItem);

  return items;
}
