import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import type { DownloadItemType } from "@/types/download/download-item";
import type { Message } from "@/types/message/message";

export type ChatFileKind = "attachment" | "asset";

export interface ChatFileItem {
  id: string;
  kind: ChatFileKind;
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
  groups: ChatFileGroup[];
  totalCount: number;
  attachmentCount: number;
  assetCount: number;
  totalBytes: number;
  attachmentBytes: number;
  assetBytes: number;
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

function canonicalizeAssetUrl(url: string, title: string): string {
  if (url.startsWith("data:")) {
    return `${title}:${url.slice(0, 80)}:${url.length}`;
  }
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

/**
 * Aggregates user-uploaded attachments and downloadable assistant assets across
 * all messages in a chat, grouping them by type with byte totals.
 *
 * ponytail: Asset byte counts come strictly from tool output metadata; we do
 * not issue HEAD requests to arbitrary external/presigned URLs. Upgrade path:
 * persist resolved byte sizes server-side when tools emit downloadable files.
 *
 * @param messages - All messages in the chat.
 * @returns Grouped file summary with attachment/asset counts and storage totals.
 * @author Maruf Bepary
 */
export function collectChatFiles(messages: Message[]): ChatFilesSummary {
  const seenAttachmentIds = new Set<string>();
  const seenAssetKeys = new Set<string>();
  const buckets = new Map<DownloadItemType, ChatFileItem[]>();

  let attachmentCount = 0;
  let assetCount = 0;
  let attachmentBytes = 0;
  let assetBytes = 0;
  let unknownSizeCount = 0;

  const addItem = (item: ChatFileItem) => {
    const list = buckets.get(item.category) ?? [];
    list.push(item);
    buckets.set(item.category, list);

    const bytes = getKnownBytes(item.sizeBytes);
    if (bytes === 0) unknownSizeCount += 1;
    if (item.kind === "attachment") {
      attachmentCount += 1;
      attachmentBytes += bytes;
    } else {
      assetCount += 1;
      assetBytes += bytes;
    }
  };

  for (const msg of messages) {
    for (const att of msg.attachments ?? []) {
      if (seenAttachmentIds.has(att.id)) continue;
      seenAttachmentIds.add(att.id);
      addItem({
        id: `att-${att.id}`,
        kind: "attachment",
        name: att.name,
        category: att.type,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        url: att.url || att.dataUrl || undefined,
        attachmentId: att.id,
        hasKey: Boolean(att.key),
        source: "Attachment",
        createdAt: msg.createdAt,
        messageId: msg.id,
      });
    }

    for (const dl of extractMessageDownloads(msg)) {
      const canonical = canonicalizeAssetUrl(dl.url, dl.title);
      if (seenAssetKeys.has(canonical)) continue;
      seenAssetKeys.add(canonical);
      addItem({
        id: `asset-${dl.id}`,
        kind: "asset",
        name: dl.title,
        category: dl.type,
        mimeType: dl.mimeType,
        sizeBytes: dl.size,
        url: dl.url,
        source: dl.source,
        createdAt: dl.createdAt ?? msg.createdAt,
        messageId: msg.id,
      });
    }
  }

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

  return {
    groups,
    totalCount: attachmentCount + assetCount,
    attachmentCount,
    assetCount,
    totalBytes: attachmentBytes + assetBytes,
    attachmentBytes,
    assetBytes,
    unknownSizeCount,
  };
}
