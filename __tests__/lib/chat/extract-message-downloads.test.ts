import { describe, expect, it } from "vitest";
import { isStorageUrl } from "@/lib/chat/downloads/download-eligibility";
import { inferDownloadType } from "@/lib/chat/downloads/download-type-inference";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import type { Message } from "@/types/message/message";
import type { ToolCallState } from "@/types/tool/tool-call";

describe("inferDownloadType", () => {
  it("correctly identifies spreadsheet extensions", () => {
    expect(inferDownloadType("xlsx")).toBe("spreadsheet");
    expect(inferDownloadType("xls")).toBe("spreadsheet");
    expect(inferDownloadType("csv")).toBe("spreadsheet");
    expect(inferDownloadType("parquet")).toBe("spreadsheet");
  });

  it("correctly identifies document extensions", () => {
    expect(inferDownloadType("pdf")).toBe("document");
    expect(inferDownloadType("docx")).toBe("document");
    expect(inferDownloadType("txt")).toBe("document");
  });

  it("correctly identifies archives", () => {
    expect(inferDownloadType("zip")).toBe("archive");
    expect(inferDownloadType("tar")).toBe("archive");
    expect(inferDownloadType("gz")).toBe("archive");
  });

  it("falls back to MIME type if extension is missing", () => {
    expect(inferDownloadType(undefined, "application/pdf")).toBe("document");
    expect(
      inferDownloadType(
        undefined,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    ).toBe("spreadsheet");
    expect(inferDownloadType(undefined, "application/zip")).toBe("archive");
    expect(inferDownloadType(undefined, "application/x-tar")).toBe("archive");
    expect(inferDownloadType(undefined, "application/gzip")).toBe("archive");
    expect(inferDownloadType(undefined, "application/x-compressed")).toBe("archive");
    expect(inferDownloadType(undefined, "image/png")).toBe("image");
    expect(inferDownloadType(undefined, "audio/mpeg")).toBe("audio");
    expect(inferDownloadType(undefined, "video/mp4")).toBe("video");
    expect(inferDownloadType(undefined, "application/json")).toBe("code");
    expect(inferDownloadType(undefined, "application/xml")).toBe("code");
    expect(inferDownloadType(undefined, "text/javascript")).toBe("code");
    expect(inferDownloadType(undefined, "application/octet-stream")).toBe("file");
    expect(inferDownloadType(undefined, undefined)).toBe("file");
  });

  it("handles unknown extension falling back to MIME type or file", () => {
    expect(inferDownloadType("unknownext", "application/pdf")).toBe("document");
    expect(inferDownloadType("unknownext")).toBe("file");
  });
});

describe("extractMessageDownloads", () => {
  const baseMessage: Message = {
    id: "msg-assistant-1",
    role: "assistant",
    content: "Here is your generated material.",
    createdAt: new Date("2026-10-07T12:00:00Z"),
    parentId: null,
    childrenIds: [],
    metadata: null,
  };

  it("handles invalid extension patterns in filenames", () => {
    const msg: Message = {
      ...baseMessage,
      content: "Check this [Bad Ext](https://example.com/file.toolongextensionname) and [Special](https://example.com/file.ext!)",
    };
    const items = extractMessageDownloads(msg);
    expect(items).toEqual([]);
  });

  it("returns empty array for user messages", () => {
    const userMsg: Message = { ...baseMessage, role: "user" };
    expect(extractMessageDownloads(userMsg)).toEqual([]);
  });

  it("extracts download from toolResults with url and filename", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: JSON.stringify({
        toolResults: [
          {
            toolCallId: "tc-1",
            toolName: "create_spreadsheet",
            result: {
              url: "https://minio.local/bucket/annual_budget.xlsx",
              filename: "annual_budget.xlsx",
              size: 45000,
            },
          },
        ],
      }),
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "annual_budget.xlsx",
      url: "https://minio.local/bucket/annual_budget.xlsx",
      type: "spreadsheet",
      extension: "xlsx",
      size: 45000,
      source: "create_spreadsheet",
    });
  });

  it("extracts download from toolResults with download_url and nested file object", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: JSON.stringify({
        toolResults: [
          {
            toolCallId: "tc-2",
            toolName: "export_report",
            result: {
              file: {
                url: "https://storage.s3.amazonaws.com/outputs/q4_summary.pdf",
                name: "Q4 Final Summary",
              },
            },
          },
        ],
      }),
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Q4 Final Summary");
    expect(items[0].type).toBe("document");
    expect(items[0].extension).toBe("pdf");
  });

  it("extracts download from activeToolCalls during streaming", () => {
    const activeCalls: ToolCallState[] = [
      {
        toolCallId: "tc-active",
        toolName: "data_exporter",
        args: {},
        result: {
          url: "https://minio.local:9000/outputs/archive.zip",
        },
      },
    ];

    const items = extractMessageDownloads(baseMessage, activeCalls);
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe("archive");
    expect(items[0].title).toBe("archive.zip");
  });

  it("extracts downloads from markdown links in message content", () => {
    const msg: Message = {
      ...baseMessage,
      content:
        "Please download the file here: [Financial Forecast](https://storage.s3.amazonaws.com/outputs/forecast.xlsx).",
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Financial Forecast");
    expect(items[0].type).toBe("spreadsheet");
    expect(items[0].url).toBe(
      "https://storage.s3.amazonaws.com/outputs/forecast.xlsx",
    );
  });

  it("extracts downloads from bare URLs in message content", () => {
    const msg: Message = {
      ...baseMessage,
      content:
        "Output generated at https://my-bucket.s3.amazonaws.com/transforms/run_result.csv for processing.",
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("run_result.csv");
    expect(items[0].type).toBe("spreadsheet");
    expect(items[0].source).toBe("Storage");
  });

  it("deduplicates identical URLs between tool results and markdown content", () => {
    const sharedUrl = "https://minio.local:9000/bucket/dedup.csv";
    const msg: Message = {
      ...baseMessage,
      content: `Download: [CSV File](${sharedUrl})`,
      metadata: JSON.stringify({
        toolResults: [
          {
            toolCallId: "tc-3",
            toolName: "csv_gen",
            result: { url: sharedUrl, filename: "dedup.csv" },
          },
        ],
      }),
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("dedup.csv");
  });

  it("extracts download from MCP tool result with stringified JSON content and s3Persisted ref", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: JSON.stringify({
        toolCalls: [
          {
            toolCallId: "tc-excel-dl",
            toolName: "download_file",
            args: { file_path: "/tmp/maruf_credentials.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-excel-dl",
            toolName: "download_file",
            result: {
              _meta: {
                "io.modelcontextprotocol/serverInfo": {
                  name: "excel-mcp-server",
                  version: "0.1.0",
                },
              },
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    s3Persisted: true,
                    attachmentId: "att-excel-1",
                    filename: "maruf_credentials.xlsx",
                    size_bytes: 5063,
                    mimeType:
                      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  }),
                },
              ],
            },
          },
        ],
      }),
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("maruf_credentials.xlsx");
    expect(items[0].type).toBe("spreadsheet");
    expect(items[0].extension).toBe("xlsx");
    expect(items[0].size).toBe(5063);
    expect(items[0].source).toBe("excel-mcp-server");
    expect(items[0].attachmentId).toBe("att-excel-1");
    expect(items[0].url).toBe("");
  });

  it("ignores legacy inline base64 payloads without s3Persisted", () => {
    const dummyBase64 =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k";
    const msg: Message = {
      ...baseMessage,
      metadata: JSON.stringify({
        toolCalls: [
          {
            toolCallId: "tc-arg-path",
            toolName: "export_excel",
            args: { file_path: "/tmp/sales_report.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-arg-path",
            toolName: "export_excel",
            result: {
              file_content: dummyBase64,
            },
          },
        ],
      }),
    };

    expect(extractMessageDownloads(msg)).toHaveLength(0);
  });

  it("extracts downloads from various structured payload formats: array, files, downloads, urls, structuredContent", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-arrays",
            toolName: "batch_export",
            result: [
              {
                url: "https://example.com/item1.pdf",
                contentType: "application/pdf",
              },
              {
                url: "https://example.com/item2.docx",
                mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              },
            ],
          },
          {
            toolCallId: "tc-nested",
            toolName: "nested_exporter",
            result: {
              structuredContent: {
                url: "https://minio.local:9000/outputs/structured.csv",
              },
              files: [
                {
                  downloadUrl: "https://example.com/file_in_list.xlsx",
                },
              ],
              downloads: [
                {
                  fileUrl: "https://example.com/download_item.parquet",
                },
              ],
              urls: [
                {
                  link: "https://example.com/link_item.tar",
                  filename: "link_item.tar",
                },
              ],
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items.length).toBeGreaterThanOrEqual(6);
    expect(items.some((i) => i.title === "item1.pdf")).toBe(true);
    expect(items.some((i) => i.title === "item2.docx")).toBe(true);
    expect(items.some((i) => i.title === "structured.csv")).toBe(true);
    expect(items.some((i) => i.title === "file_in_list.xlsx")).toBe(true);
    expect(items.some((i) => i.title === "download_item.parquet")).toBe(true);
    expect(items.some((i) => i.title === "link_item.tar")).toBe(true);
  });

  it("extracts only storage URLs from plain text tool output", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-text-embedded",
            toolName: "shell_curl",
            result: "Generated export at https://example.com/archive.zip and report at https://my-bucket.s3.amazonaws.com/outputs/data.csv",
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("data.csv");
  });

  it("extracts base64 data key when accompanied by mimeType or fileName or file_path", () => {
    const dummyBase64 =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k";
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-data-key",
            toolName: "converter",
            result: {
              s3Persisted: true,
              attachmentId: "att-img-1",
              fileName: "converted.png",
              contentType: "image/png",
              size: 1200,
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("converted.png");
    expect(items[0].type).toBe("image");
    expect(items[0].attachmentId).toBe("att-img-1");
  });

  it("handles MCP resource and text content blocks while skipping raw base64 image blocks", () => {
    const dummyBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-mcp-blocks",
            toolName: "image_server",
            result: {
              content: [
                null,
                {
                  type: "image",
                  data: dummyBase64,
                  mimeType: "image/png",
                },
                {
                  type: "resource",
                  resource: {
                    url: "https://minio.local:9000/outputs/res.csv",
                  },
                },
                {
                  type: "text",
                  text: "Plain non-json text containing https://minio.local:9000/outputs/file.txt",
                },
              ],
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(2);
    expect(items.some((i) => i.title === "res.csv")).toBe(true);
    expect(items.some((i) => i.title === "file.txt")).toBe(true);
  });

  it("ignores generic titles like 'download', 'link', 'file', 'here' in favor of filename", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-generic-title",
            toolName: "file_tool",
            result: {
              url: "https://example.com/actual_report.pdf",
              filename: "download",
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("actual_report.pdf");
  });

  it("handles s3Persisted ref without title falling back to 'download' and deduplicates by attachmentId", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-notitle-ref",
            toolName: "binary_tool",
            result: {
              s3Persisted: true,
              attachmentId: "att-no-title",
              size: 128,
            },
          },
          {
            toolCallId: "tc-dup-ref",
            toolName: "binary_tool",
            result: {
              s3Persisted: true,
              attachmentId: "att-no-title",
              size: 128,
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("download");
    expect(items[0].attachmentId).toBe("att-no-title");
  });

  it("canonicalizes malformed URL using query split fallback when new URL throws", () => {
    const malformedUrl = "http://[invalid-ipv6/download.csv?token=123";
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-badurl",
            toolName: "bad_url_tool",
            result: {
              download_url: malformedUrl,
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("download.csv");
  });

  it("rejects incomplete s3Persisted refs without attachmentId", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-missing-id",
            toolName: "data_tool",
            result: { s3Persisted: true, filename: "missing.bin" },
          },
          {
            toolCallId: "tc-blank-id",
            toolName: "data_tool",
            result: { s3Persisted: true, attachmentId: "   ", filename: "blank.bin" },
          },
        ],
      },
    };
    expect(extractMessageDownloads(msg)).toHaveLength(0);
  });

  it("handles record mimeType candidate on s3Persisted refs", () => {
    const mimeMsg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-mime",
            toolName: "pdf_tool",
            result: {
              s3Persisted: true,
              attachmentId: "att-pdf-1",
              mimeType: "application/pdf",
              filename: "sample.pdf",
              size: 1024,
            },
          },
          {
            toolCallId: "tc-mime-2",
            toolName: "pdf_tool",
            result: {
              s3Persisted: true,
              attachmentId: "att-pdf-2",
              mime_type: "application/pdf",
              filename: "sample2.pdf",
              size: 2048,
            },
          },
        ],
      },
    };
    const items = extractMessageDownloads(mimeMsg);
    expect(items).toHaveLength(2);
    expect(items[0].mimeType).toBe("application/pdf");
    expect(items[1].mimeType).toBe("application/pdf");
  });

  it("handles plain text URLs keeping only storage domains", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-txt",
            toolName: "storage_log",
            result:
              "Visit https://example.com/no-extension-page and https://s3.amazonaws.com/mybucket/data",
          },
        ],
      },
    };
    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe("https://s3.amazonaws.com/mybucket/data");
  });

  it("handles primitive, null, and empty payloads safely in tool results and metadata", () => {
    // Falsy payload, number payload, boolean payload, null item in toolResults
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          null,
          "primitive-string-without-url",
          {
            toolCallId: "tc-primitives",
            // missing toolName -> defaults to "tool"
            result: 12345,
          },
          {
            toolCallId: "tc-null",
            toolName: "null_tool",
            result: null,
          },
          {
            toolCallId: "tc-invalid-url",
            toolName: "ftp_tool",
            result: { url: "ftp://example.com/file.zip" },
          },
        ],
      },
    };
    expect(extractMessageDownloads(msg)).toHaveLength(0);

    // metadata is invalid JSON string
    const invalidJsonMsg: Message = {
      ...baseMessage,
      metadata: "{invalid-json",
    };
    expect(extractMessageDownloads(invalidJsonMsg)).toHaveLength(0);

    // metadata is JSON primitive
    const primitiveJsonMsg: Message = {
      ...baseMessage,
      metadata: "12345",
    };
    expect(extractMessageDownloads(primitiveJsonMsg)).toHaveLength(0);
  });

  it("handles activeToolCalls with missing or empty results", () => {
    const activeTools: ToolCallState[] = [
      {
        toolCallId: "call_active_no_res",
        toolName: "running_tool",
        state: "call",
        // result is undefined
      },
    ];
    expect(extractMessageDownloads(baseMessage, activeTools)).toHaveLength(0);
  });

  it("handles markdown storage URLs with Storage source label and handles empty content", () => {
    const msg: Message = {
      ...baseMessage,
      content: "Download from S3: [Data Dump](https://s3.amazonaws.com/mybucket/archive)",
    };
    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].source).toBe("Storage");

    const emptyContentMsg: Message = {
      ...baseMessage,
      content: "",
    };
    expect(extractMessageDownloads(emptyContentMsg)).toHaveLength(0);
  });

  it("extracts download from tool result using explicit download_url property", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-output-field",
            toolName: "exporter",
            result: { download_url: "https://example.com/output-report.pdf" },
          },
        ],
      },
    };
    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("output-report.pdf");
  });

  it("ignores non-storage external markdown links in message content", () => {
    const msg: Message = {
      ...baseMessage,
      content: "Read the spec: [Spec Document](https://example.com/docs/spec.pdf)",
    };
    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(0);
  });

  it("ignores raw base64url payloads without s3Persisted", () => {
    const base64UrlData =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k-_12";
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-b64url",
            toolName: "url_safe_b64",
            result: { data: base64UrlData, filename: "safe.bin" },
          },
        ],
      },
    };
    expect(extractMessageDownloads(msg)).toHaveLength(0);
  });

  it("ignores base64 data shorter than 20 characters", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-short-b64",
            toolName: "short_tool",
            result: { data: "dGVzdA==", filename: "short.bin" },
          },
        ],
      },
    };
    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(0);
  });

  it("excludes get_file_url tool results returning presigned attachment URLs", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-get-file-url",
            toolName: "get_file_url",
            result: {
              url: "https://minio.local:9000/attachments/ITALIC%20Benchmark.xlsx?X-Amz-Signature=abc123",
              filename: "ITALIC Benchmark.xlsx",
            },
          },
        ],
      },
    };

    expect(extractMessageDownloads(msg)).toEqual([]);
  });

  it("excludes unmodified staged file flows including explicit download_file with no mutation tool", () => {
    const dummyBase64 =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k";
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          {
            toolCallId: "tc-upload",
            toolName: "upload_file",
            args: { file_url: "https://minio.local:9000/attachments/ITALIC.xlsx" },
          },
          {
            toolCallId: "tc-meta",
            toolName: "get_workbook_metadata",
            args: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
          {
            toolCallId: "tc-summary",
            toolName: "get_sheet_summary",
            args: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            args: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-upload",
            toolName: "upload_file",
            result: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
          {
            toolCallId: "tc-meta",
            toolName: "get_workbook_metadata",
            result: { sheets: ["Sheet1"] },
          },
          {
            toolCallId: "tc-summary",
            toolName: "get_sheet_summary",
            result: { rows: 10 },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            result: {
              file_content: dummyBase64,
              filename: "excel_mcp_fu5wbe_m.xlsx",
            },
          },
        ],
      },
    };

    expect(extractMessageDownloads(msg)).toEqual([]);
  });

  it("extracts download when staged file is modified before download_file", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          {
            toolCallId: "tc-upload",
            toolName: "upload_file",
            args: { file_url: "https://minio.local:9000/attachments/ITALIC.xlsx" },
          },
          {
            toolCallId: "tc-write",
            toolName: "write_cells",
            args: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx", range: "A1" },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            args: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-upload",
            toolName: "upload_file",
            result: { file_path: "/tmp/excel_mcp_fu5wbe_m.xlsx" },
          },
          {
            toolCallId: "tc-write",
            toolName: "write_cells",
            result: { ok: true },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            result: {
              s3Persisted: true,
              attachmentId: "att-mod-1",
              filename: "excel_mcp_fu5wbe_m.xlsx",
              size: 1024,
              mimeType:
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("excel_mcp_fu5wbe_m.xlsx");
    expect(items[0].type).toBe("spreadsheet");
    expect(items[0].attachmentId).toBe("att-mod-1");
  });

  it("excludes RivalSearchMCP / web search tool results from download extraction", () => {
    const structuredSearchMsg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-rival",
            toolName: "rival_search",
            result: {
              results: [
                {
                  title: "Benchmark PDF",
                  url: "https://arxiv.org/pdf/2301.00001.pdf",
                  link: "https://example.com/data.csv",
                },
              ],
            },
          },
        ],
      },
    };
    expect(extractMessageDownloads(structuredSearchMsg)).toEqual([]);

    const mcpTextSearchMsg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-web-search",
            toolName: "web_search",
            result: {
              content: [
                {
                  type: "text",
                  text: "Found https://example.com/report.pdf and https://github.com/org/repo/blob/main/index.ts",
                },
              ],
            },
          },
        ],
      },
    };
    expect(extractMessageDownloads(mcpTextSearchMsg)).toEqual([]);
  });

  it("extracts only storage links when assistant markdown has both external web links and storage links", () => {
    const msg: Message = {
      ...baseMessage,
      content:
        "See [Paper](https://example.com/paper.pdf) and download [Forecast](https://storage.s3.amazonaws.com/outputs/forecast.xlsx).",
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Forecast");
    expect(items[0].url).toBe(
      "https://storage.s3.amazonaws.com/outputs/forecast.xlsx",
    );
  });

  it("extracts genuine file-creating tools with explicit download_url, storage url, or metadata+url", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-dl-url",
            toolName: "generate_pdf",
            result: { download_url: "https://cdn.example.com/out/report.pdf" },
          },
          {
            toolCallId: "tc-storage",
            toolName: "export_csv",
            result: { url: "https://minio.local:9000/outputs/metrics.csv" },
          },
          {
            toolCallId: "tc-meta-url",
            toolName: "build_bundle",
            result: {
              url: "https://cdn.example.com/assets/bundle.zip",
              filename: "bundle.zip",
              size: 1024,
            },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.title)).toEqual([
      "report.pdf",
      "metrics.csv",
      "bundle.zip",
    ]);
  });

  it("skips error tool results cleanly", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-err-1",
            toolName: "generate_pdf",
            result: {
              error: "Failed to generate",
              download_url: "https://minio.local:9000/outputs/partial.pdf",
            },
          },
          {
            toolCallId: "tc-err-2",
            toolName: "export_csv",
            result: {
              isError: true,
              url: "https://minio.local:9000/outputs/failed.csv",
            },
          },
        ],
      },
    };

    expect(extractMessageDownloads(msg)).toEqual([]);
  });

  it("ignores bare non-storage URLs in markdown and unknown MCP content types", () => {
    const msg: Message = {
      ...baseMessage,
      content: "Reference: https://example.com/reference.pdf",
      metadata: {
        toolResults: [
          {
            toolCallId: "tc-edge",
            toolName: "custom_tool",
            result: {
              structuredContent: null,
              content: [
                { type: "text", text: "" },
                { type: "unknown", data: "ignored" },
              ],
            },
          },
        ],
      },
    };

    expect(extractMessageDownloads(msg)).toEqual([]);
  });

  it("handles staged path edge cases: invalid toolCalls, errored mutations, and pathless server mutations", () => {
    const dummyBase64 =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k";

    // Errored mutation should NOT mark staged file as modified
    const erroredMutationMsg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          null,
          {
            toolCallId: "tc-up",
            toolName: "upload_file",
            args: { file_path: "/tmp/staged.xlsx" },
          },
          {
            toolCallId: "tc-mut-err",
            toolName: "write_cells",
            args: { file_path: "/tmp/staged.xlsx" },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            args: { file_path: "/tmp/staged.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-up",
            toolName: "upload_file",
            result: { file_path: "/tmp/staged.xlsx" },
          },
          {
            toolCallId: "tc-mut-err",
            toolName: "write_cells",
            result: { error: "Permission denied" },
          },
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            result: { file_content: dummyBase64, filename: "staged.xlsx" },
          },
        ],
      },
    };
    expect(extractMessageDownloads(erroredMutationMsg)).toEqual([]);

    // Pathless mutation on same server marks staged file as modified; download without path also passes
    const pathlessMutationMsg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          {
            toolCallId: "tc-up",
            toolName: "upload_file",
            args: { file_path: "/tmp/staged2.xlsx" },
          },
          {
            toolCallId: "tc-mut-pathless",
            toolName: "write_cells",
            args: { range: "A1" },
          },
          {
            toolCallId: "tc-dl-nopath",
            toolName: "download_file",
            args: {},
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-up",
            toolName: "upload_file",
            result: { file_path: "/tmp/staged2.xlsx" },
          },
          {
            toolCallId: "tc-mut-pathless",
            toolName: "write_cells",
            result: { ok: true },
          },
          {
            toolCallId: "tc-dl-nopath",
            toolName: "download_file",
            result: {
              download_url: "https://minio.local:9000/outputs/staged2.xlsx",
            },
          },
        ],
      },
    };
    expect(extractMessageDownloads(pathlessMutationMsg)).toHaveLength(1);
  });

  it("covers serverName web-search exclusion, basename staged matching, zero-size metadata, and extensionless download_url rules", () => {
    const dummyBase64 =
      "UEsDBBQAAAAIAHt0R11Gx01IlQAAAM0AAAAQAAAAZG9jUHJvcHMvYXBwLnhtbE3PTQvCMAwG4L9SdreZih6k";

    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          {
            toolCallId: "tc-up-base",
            toolName: "upload_file",
            args: { file_path: "/tmp/dir1/report.xlsx" },
          },
          {
            toolCallId: "tc-dl-base",
            toolName: "download_file",
            args: { file_path: "/other/dir2/report.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-up-base",
            toolName: "upload_file",
            result: { file_path: "/tmp/dir1/report.xlsx" },
          },
          {
            toolCallId: "tc-dl-base",
            toolName: "download_file",
            result: { file_content: dummyBase64, filename: "report.xlsx" },
          },
          {
            toolCallId: "tc-server-search",
            toolName: "query_tool",
            serverName: "rival-search-mcp",
            result: { url: "https://example.com/data.csv", filename: "data.csv" },
          },
          {
            toolCallId: "tc-zero-size",
            toolName: "generic_tool",
            result: { url: "https://example.com/empty.csv", size: 0 },
          },
          {
            toolCallId: "tc-dl-storage-noext",
            toolName: "exporter",
            result: { download_url: "https://minio.local:9000/outputs/artifact" },
          },
          {
            toolCallId: "tc-dl-mime-noext",
            toolName: "exporter",
            result: {
              download_url: "https://cdn.example.com/get?id=42",
              mimeType: "application/pdf",
            },
          },
          {
            toolCallId: "tc-dl-invalid-noext",
            toolName: "exporter",
            result: { download_url: "https://cdn.example.com/page?id=99" },
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.url)).toEqual([
      "https://minio.local:9000/outputs/artifact",
      "https://cdn.example.com/get?id=42",
    ]);
  });

  it("handles pathless upload_file and pathless download_file with string result while unmodified staged file exists", () => {
    const msg: Message = {
      ...baseMessage,
      metadata: {
        toolCalls: [
          {
            toolCallId: "tc-up-nopath",
            toolName: "upload_file",
            args: {},
          },
          {
            toolCallId: "tc-up-withpath",
            toolName: "upload_file",
            args: { file_path: "/tmp/keep_unmodified.xlsx" },
          },
          {
            toolCallId: "tc-dl-str",
            toolName: "download_file",
            args: {},
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-up-nopath",
            toolName: "upload_file",
            result: { ok: true },
          },
          {
            toolCallId: "tc-up-withpath",
            toolName: "upload_file",
            result: { file_path: "/tmp/keep_unmodified.xlsx" },
          },
          {
            toolCallId: "tc-dl-str",
            toolName: "download_file",
            result: "Saved to https://minio.local:9000/outputs/final.xlsx",
          },
        ],
      },
    };

    const items = extractMessageDownloads(msg);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("final.xlsx");
  });

  it("preserves titles containing 'link' or 'file' as substrings rather than exact generic words", () => {
    const items = extractMessageDownloads({
      id: "msg-substr",
      role: "assistant",
      content:
        "See [linked_report.pdf](http://localhost:9000/ai-client-uploads/abc.pdf) and [link](http://localhost:9000/ai-client-uploads/def.pdf)",
    });

    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("linked_report.pdf");
    expect(items[1].title).toBe("def.pdf");
  });

  it("recognizes IPv6 loopback [::1] and workflow/upload storage paths in isStorageUrl", () => {
    expect(isStorageUrl("http://[::1]:9000/bucket/file.pdf")).toBe(true);
    expect(isStorageUrl("http://[::1]:8080/file.pdf")).toBe(true);
    expect(isStorageUrl("https://cdn.example.com/attachments/a.pdf")).toBe(true);
    expect(isStorageUrl("https://cdn.example.com/workflow-outputs/b.xlsx")).toBe(true);
    expect(isStorageUrl("https://cdn.example.com/workflow-inputs/c.csv")).toBe(true);
    expect(isStorageUrl("https://cdn.example.com/ai-client-uploads/d.png")).toBe(true);
    expect(isStorageUrl("https://example.com/docs/readme.pdf")).toBe(false);
  });

  it("handles staged tool calls without toolCallId when filtering unmodified staged downloads", () => {
    const items = extractMessageDownloads({
      id: "msg-no-tcid",
      role: "assistant",
      metadata: {
        toolCalls: [
          {
            toolName: "upload_file",
            args: { file_path: "/tmp/staged.xlsx" },
          },
        ],
        toolResults: [
          {
            toolCallId: "tc-dl",
            toolName: "download_file",
            result: {
              file_path: "/tmp/staged.xlsx",
              download_url: "https://minio.local:9000/attachments/staged.xlsx",
            },
          },
        ],
      },
    });

    expect(items).toEqual([]);
  });
});
