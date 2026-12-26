/** Extracted binary file payload decoded from an MCP or tool result. */
export interface ExtractedBinaryFilePayload {
  kind: "file";
  base64: string;
  encoding: "base64" | "base64url";
  filename?: string;
  mimeType?: string;
}

/** Discriminated marker returned when a base64 payload exceeds the pre-decode size cap. */
export interface OversizedBinaryFilePayload {
  kind: "oversized";
  filename?: string;
}

export type BinaryFilePayloadResult =
  | ExtractedBinaryFilePayload
  | OversizedBinaryFilePayload;
