export interface ExtractedPayloadItem {
  url: string;
  title?: string;
  size?: number;
  mimeType?: string;
  attachmentId?: string;
}

export interface PayloadContext {
  toolName: string;
  serverName?: string;
  toolArgs?: unknown;
}
