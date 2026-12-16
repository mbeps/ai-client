import { describe, expect, it } from "vitest";
import {
  ALLOWED_DOCUMENT_TYPES,
  ALLOWED_IMAGE_TYPES,
  ALLOWED_SPREADSHEET_TYPES,
  CHAT_ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_DOCUMENT_CHARS,
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGE_SIZE_BYTES,
  MAX_SPREADSHEET_SIZE_BYTES,
  SPREADSHEET_EXTENSIONS,
} from "@/config/attachments";
import { MCP_SETTINGS } from "@/config/mcp";

describe("attachment configuration", () => {
  it("keeps accepted file inputs consistent with supported formats", () => {
    expect([...ALLOWED_IMAGE_TYPES]).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp"]);
    expect([...ALLOWED_DOCUMENT_TYPES]).toEqual(["application/pdf", "text/plain", "text/markdown"]);
    expect(ALLOWED_SPREADSHEET_TYPES.has("text/csv")).toBe(true);
    expect([...SPREADSHEET_EXTENSIONS]).toEqual([".xlsx", ".xlsm", ".xls", ".csv"]);
    const accepted = CHAT_ATTACHMENT_ACCEPT.split(",");
    for (const value of [...ALLOWED_IMAGE_TYPES, ...ALLOWED_DOCUMENT_TYPES, ".md", ...SPREADSHEET_EXTENSIONS]) {
      expect(accepted).toContain(value);
    }
  });

  it("defines per-type size and message limits", () => {
    expect([MAX_IMAGE_SIZE_BYTES, MAX_DOCUMENT_SIZE_BYTES, MAX_SPREADSHEET_SIZE_BYTES]).toEqual([2, 20, 50].map((mb) => mb * 1024 * 1024));
    expect([MAX_IMAGES_PER_MESSAGE, MAX_ATTACHMENTS_PER_MESSAGE, MAX_DOCUMENT_CHARS]).toEqual([3, 5, 50_000]);
  });
});

it("bounds MCP timeouts, discovery and server counts", () => {
  expect(MCP_SETTINGS).toEqual({
    MCP_TIMEOUT_MS: 10_000, MCP_TOOL_CALL_TIMEOUT_MS: 120_000,
    MCP_CLOSE_TIMEOUT_MS: 3_000, MAX_MCP_SERVERS_PER_USER: 50,
    MAX_MCP_ITEMS_PER_SERVER: 500, MAX_DISCOVERY_PAGES: 20,
    PROMPT_DISCOVERY_CONCURRENCY: 5,
  });
});
