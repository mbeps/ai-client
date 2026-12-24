import type { DownloadItemType } from "@/types/download/download-item";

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
