import { classifyFileOrigin } from "@/lib/attachments/classify-file-origin";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import type { DownloadItemType } from "@/types/download/download-item";
import type { Message } from "@/types/message/message";

export type ChatFileKind = "attachment" | "asset";

export interface ChatFileItem {
  id: string;
  kind: ChatFileKind;
  origin: "user" | "agent";
  name: string;
  category: DownloadItemType;
  mimeType?: string;
  sizeBytes?: number;
  url?: string;
  attachmentId?: string;
  hasKey?: boolean;
  source?: string;
  createdAt?: Date | string;
  messageId: string;
}

export interface ChatFileGroup {
  type: DownloadItemType;
  label: string;
  items: ChatFileItem[];
  totalBytes: number;
  unknownSizeCount: number;
}

export interface ChatFilesSummary {
  userGroups: ChatFileGroup[];
  agentGroups: ChatFileGroup[];
  totalCount: number;
  userCount: number;
  agentCount: number;
  totalBytes: number;
  userBytes: number;
  agentBytes: number;
  unknownSizeCount: number;
}

const CATEGORY_ORDER: readonly DownloadItemType[] = [
  "image",
  "document",
  "spreadsheet",
  "code",
  "audio",
  "video",
  "archive",
  "file",
];

const CATEGORY_LABELS: Record<DownloadItemType, string> = {
  image: "Images",
  document: "Documents",
  spreadsheet: "Spreadsheets",
  code: "Code & Data",
  audio: "Audio",
  video: "Video",
  archive: "Archives",
  file: "Files",
};

function canonicalizeAssetUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return url.split("?")[0];
  }
}

function toTimestamp(value?: Date | string): number {
  if (!value) return 0;
  const ms = typeof value === "string" ? Date.parse(value) : value.getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function getKnownBytes(sizeBytes?: number): number {
  return typeof sizeBytes === "number" &&
    Number.isFinite(sizeBytes) &&
    sizeBytes > 0
    ? sizeBytes
    : 0;
}

function buildGroups(
  buckets: Map<DownloadItemType, ChatFileItem[]>,
): ChatFileGroup[] {
  const groups: ChatFileGroup[] = [];
  for (const type of CATEGORY_ORDER) {
    const items = buckets.get(type);
    if (!items || items.length === 0) continue;
    items.sort((a, b) => toTimestamp(b.createdAt) - toTimestamp(a.createdAt));

    let groupBytes = 0;
    let groupUnknown = 0;
    for (const item of items) {
      const bytes = getKnownBytes(item.sizeBytes);
      if (bytes === 0) {
        groupUnknown += 1;
      } else {
        groupBytes += bytes;
      }
    }

    groups.push({
      type,
      label: CATEGORY_LABELS[type],
      items,
      totalBytes: groupBytes,
      unknownSizeCount: groupUnknown,
    });
  }
  return groups;
}

/**
 * Aggregates user-uploaded attachments and agent/MCP-generated files across all
 * messages in a chat, split into **User files** and **Agent files** sections with
 * file-type accordions and byte totals.
 *
 * @param messages - All messages in the chat.
 * @returns Origin-grouped file summary with counts and storage totals.
 * @author Maruf Bepary
 */
export function collectChatFiles(messages: Message[]): ChatFilesSummary {
  const seenAttachmentIds = new Set<string>();
  const seenAssetKeys = new Set<string>();
  const userBuckets = new Map<DownloadItemType, ChatFileItem[]>();
  const agentBuckets = new Map<DownloadItemType, ChatFileItem[]>();

  let userCount = 0;
  let agentCount = 0;
  let userBytes = 0;
  let agentBytes = 0;
  let unknownSizeCount = 0;

  const addItem = (item: ChatFileItem) => {
    const buckets = item.origin === "agent" ? agentBuckets : userBuckets;
    const list = buckets.get(item.category) ?? [];
    list.push(item);
    buckets.set(item.category, list);

    const bytes = getKnownBytes(item.sizeBytes);
    if (bytes === 0) unknownSizeCount += 1;
    if (item.origin === "agent") {
      agentCount += 1;
      agentBytes += bytes;
    } else {
      userCount += 1;
      userBytes += bytes;
    }
  };

  for (const msg of messages) {
    const downloads = extractMessageDownloads(msg);
    const sourceByAttachmentId = new Map<string, string>();
    for (const dl of downloads) {
      if (dl.attachmentId && dl.source) {
        sourceByAttachmentId.set(dl.attachmentId, dl.source);
      }
    }

    for (const att of msg.attachments ?? []) {
      if (seenAttachmentIds.has(att.id)) continue;
      seenAttachmentIds.add(att.id);
      const origin = classifyFileOrigin({ role: msg.role, key: att.key });
      const source =
        origin === "agent"
          ? (sourceByAttachmentId.get(att.id) ?? "Assistant")
          : "Upload";
      addItem({
        id: `att-${att.id}`,
        kind: "attachment",
        origin,
        name: att.name,
        category: att.type,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        url: att.url || att.dataUrl || undefined,
        attachmentId: att.id,
        hasKey: Boolean(att.key),
        source,
        createdAt: msg.createdAt,
        messageId: msg.id,
      });
    }

    for (const dl of downloads) {
      if (dl.attachmentId) {
        if (seenAttachmentIds.has(dl.attachmentId)) continue;
        seenAttachmentIds.add(dl.attachmentId);
      } else {
        const canonical = canonicalizeAssetUrl(dl.url);
        if (seenAssetKeys.has(canonical)) continue;
        seenAssetKeys.add(canonical);
      }
      addItem({
        id: `asset-${dl.id}`,
        kind: "asset",
        origin: "agent",
        name: dl.title,
        category: dl.type,
        mimeType: dl.mimeType,
        sizeBytes: dl.size,
        url: dl.url || undefined,
        attachmentId: dl.attachmentId,
        hasKey: Boolean(dl.attachmentId),
        source: dl.source ?? "Assistant",
        createdAt: dl.createdAt ?? msg.createdAt,
        messageId: msg.id,
      });
    }
  }

  return {
    userGroups: buildGroups(userBuckets),
    agentGroups: buildGroups(agentBuckets),
    totalCount: userCount + agentCount,
    userCount,
    agentCount,
    totalBytes: userBytes + agentBytes,
    userBytes,
    agentBytes,
    unknownSizeCount,
  };
}
