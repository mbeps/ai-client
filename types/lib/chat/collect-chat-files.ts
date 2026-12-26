import type { DownloadItemType } from "@/types/download/download-item";

/** Whether a chat file is a user-uploaded attachment or an agent-generated asset. */
export type ChatFileKind = "attachment" | "asset";

/** Normalized file entry collected from chat messages. */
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

/** Files grouped by download category with aggregate byte totals. */
export interface ChatFileGroup {
  type: DownloadItemType;
  label: string;
  items: ChatFileItem[];
  totalBytes: number;
  unknownSizeCount: number;
}

/** Aggregated file listing and byte totals across a chat conversation. */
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
