/** Extracted binary file payload decoded from an MCP or tool result. */
export interface ExtractedBinaryFilePayload {
  base64: string;
  encoding: "base64" | "base64url";
  filename?: string;
  mimeType?: string;
}
