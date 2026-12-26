import { describe, expect, it } from "vitest";
import { extractBinaryFilePayload } from "@/lib/attachments/file-payload-extractor";

const VALID_BASE64 = "UEsDBBQAAAAIAExampleBase64Payload123456789==";

describe("extractBinaryFilePayload", () => {
  it("returns null for null, undefined, primitives, and non-JSON strings", () => {
    expect(extractBinaryFilePayload(null)).toBeNull();
    expect(extractBinaryFilePayload(undefined)).toBeNull();
    expect(extractBinaryFilePayload(42)).toBeNull();
    expect(extractBinaryFilePayload("plain text message")).toBeNull();
    expect(extractBinaryFilePayload({})).toBeNull();
  });

  it("rejects base64 strings shorter than 20 characters or with invalid characters", () => {
    expect(
      extractBinaryFilePayload({ file_content: "shortBase64==", filename: "a.xlsx" }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        file_content: "not valid base64 with spaces and symbols!@#$%^&*()",
        filename: "a.xlsx",
      }),
    ).toBeNull();
  });

  it("extracts from flat record keys and strips whitespace from base64", () => {
    const keys = [
      "file_content",
      "fileContent",
      "content_base64",
      "contentBase64",
      "base64",
      "file_data",
      "fileData",
      "blob",
    ] as const;

    for (const key of keys) {
      const result = extractBinaryFilePayload({
        [key]: `  ${VALID_BASE64.slice(0, 12)}\n${VALID_BASE64.slice(12)}  `,
        filename: "/tmp/out/report.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      expect(result).toEqual({
        kind: "file",
        base64: VALID_BASE64,
        encoding: "base64",
        filename: "report.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    }
  });

  it("supports url-safe base64 characters with base64url encoding", () => {
    const urlSafe = "UEsDBBQ-_AAIAExampleBase64Payload123456789==";
    expect(
      extractBinaryFilePayload({
        file_content: urlSafe,
        filename: "safe.bin",
      }),
    ).toEqual({
      kind: "file",
      base64: urlSafe,
      encoding: "base64url",
      filename: "safe.bin",
      mimeType: undefined,
    });
  });

  it("rejects plain kebab-case slugs, generic name/path data records, and invalid base64 lengths", () => {
    expect(
      extractBinaryFilePayload({
        name: "Report",
        path: "/tmp/a",
        data: "some-long-kebab-case-identifier",
      }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        filename: "report.pdf",
        data: "some-long-kebab-case-identifier",
      }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        file_content: "UEsDBBQAAAAIAExample=", // length % 4 === 1
        filename: "a.bin",
      }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        file_content: "UEsDBBQAAAAIAExampleBase64=", // padded with length % 4 !== 0
        filename: "a.bin",
      }),
    ).toBeNull();
  });

  it("extracts guarded data field only when explicit file indications exist", () => {
    expect(extractBinaryFilePayload({ data: VALID_BASE64 })).toBeNull();

    expect(
      extractBinaryFilePayload({
        data: VALID_BASE64,
        contentType: "application/pdf",
        file_path: "C:\\exports\\summary.pdf",
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "summary.pdf",
      mimeType: "application/pdf",
    });

    expect(
      extractBinaryFilePayload(
        { data: VALID_BASE64 },
        { file_path: "/work/from-args.xlsx" },
      ),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "from-args.xlsx",
      mimeType: undefined,
    });
  });

  it("parses JSON string payloads and extracts mime_type", () => {
    const result = extractBinaryFilePayload(
      JSON.stringify({
        fileContent: VALID_BASE64,
        file_name: "data.csv",
        mime_type: "text/csv",
      }),
    );
    expect(result).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "data.csv",
      mimeType: "text/csv",
    });
  });

  it("extracts from MCP content[] text JSON, image, and resource blocks", () => {
    expect(
      extractBinaryFilePayload({
        content: [
          null,
          { type: "text", text: "ignored plain text" },
          {
            type: "text",
            text: JSON.stringify({ file_content: VALID_BASE64, filename: "nested.xlsx" }),
          },
        ],
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "nested.xlsx",
      mimeType: undefined,
    });

    expect(
      extractBinaryFilePayload({
        filename: "chart.png",
        content: [
          { type: "image", data: VALID_BASE64, mimeType: "image/png" },
        ],
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "chart.png",
      mimeType: "image/png",
    });

    expect(
      extractBinaryFilePayload({
        content: [{ type: "image", data: VALID_BASE64 }],
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: undefined,
      mimeType: "image/png",
    });

    expect(
      extractBinaryFilePayload({
        content: [
          {
            type: "resource",
            resource: {
              blob: VALID_BASE64,
              uri: "file:///tmp/out/book.xlsx",
              mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            },
          },
        ],
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: undefined,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  });

  it("extracts from structuredContent", () => {
    expect(
      extractBinaryFilePayload({
        structuredContent: {
          blob: VALID_BASE64,
          fileName: "structured.xlsx",
        },
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: "structured.xlsx",
      mimeType: undefined,
    });
  });

  it("falls back to undefined filename/mime when missing or empty", () => {
    expect(
      extractBinaryFilePayload({
        file_content: VALID_BASE64,
        filename: "   ",
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: undefined,
      mimeType: undefined,
    });
    expect(
      extractBinaryFilePayload({
        file_content: VALID_BASE64,
        file_path: "///",
      }),
    ).toEqual({
      kind: "file",
      base64: VALID_BASE64,
      encoding: "base64",
      filename: undefined,
      mimeType: undefined,
    });
    expect(
      extractBinaryFilePayload({
        file_content: "   short   \n   abc   ",
        filename: "a.bin",
      }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        data: "short-invalid",
        filename: "a.bin",
      }),
    ).toBeNull();
    expect(
      extractBinaryFilePayload({
        structuredContent: { status: "ok" },
        content: [
          { type: "image", data: "short" },
          { type: "resource", resource: { uri: "file:///empty.txt" } },
          { type: "unknown" },
        ],
      }),
    ).toBeNull();
  });

  it("flags oversized base64 payloads as { kind: 'oversized' } across record, data, and image blocks", () => {
    const oversized = "A".repeat(70_000_000);
    expect(
      extractBinaryFilePayload({ file_content: oversized, filename: "big.bin" }),
    ).toEqual({ kind: "oversized", filename: "big.bin" });
    expect(
      extractBinaryFilePayload({ data: oversized, filename: "big-data.bin" }),
    ).toEqual({ kind: "oversized", filename: "big-data.bin" });
    expect(
      extractBinaryFilePayload({
        filename: "big.png",
        content: [{ type: "image", data: oversized }],
      }),
    ).toEqual({ kind: "oversized", filename: "big.png" });
  });
});
