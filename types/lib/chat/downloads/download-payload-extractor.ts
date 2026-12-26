/** Downloadable item extracted from a tool result payload. */
export interface ExtractedPayloadItem {
  url: string;
  title?: string;
  size?: number;
  mimeType?: string;
  attachmentId?: string;
}

/** Tool call context passed to download payload extractors. */
export interface PayloadContext {
  toolName: string;
  serverName?: string;
  toolArgs?: unknown;
}
