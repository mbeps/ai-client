import { describe, expect, it } from "vitest";
import { resolveDownloadToolName } from "@/lib/attachments/resolve-download-tool-name";

describe("resolveDownloadToolName", () => {
  it("returns null when no download-like tool exists", () => {
    expect(resolveDownloadToolName([])).toBeNull();
    expect(resolveDownloadToolName(["read_sheet", "write_cell"])).toBeNull();
  });

  it("prioritizes exact preferred tool names in order", () => {
    expect(
      resolveDownloadToolName(["fetch_file", "read_file", "download_file"]),
    ).toBe("download_file");
    expect(resolveDownloadToolName(["fetch_file", "export_file"])).toBe(
      "export_file",
    );
    expect(resolveDownloadToolName(["fetch_file", "get_file"])).toBe(
      "get_file",
    );
    expect(resolveDownloadToolName(["get_file_content", "read_file"])).toBe(
      "read_file",
    );
  });

  it("falls back to regex match for download, export, or get_file", () => {
    expect(
      resolveDownloadToolName(["list_sheets", "excel_download_workbook"]),
    ).toBe("excel_download_workbook");
    expect(resolveDownloadToolName(["custom_EXPORT_pdf"])).toBe(
      "custom_EXPORT_pdf",
    );
    expect(resolveDownloadToolName(["mcp_get_file_bytes"])).toBe(
      "mcp_get_file_bytes",
    );
  });
});
