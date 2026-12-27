import { beforeEach, describe, expect, it, vi } from "vitest";
import * as xlsx from "xlsx";

const { mockLog, mockDownloadObject } = vi.hoisted(() => ({
  mockLog: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
  mockDownloadObject: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: mockDownloadObject,
}));

import { applyDownloadFallbackIfMutated } from "@/lib/workflows/step-workbook-fallback";
import type { ApplyDownloadFallbackParams } from "@/types/lib/workflows/step-workbook-fallback";

function makeValidXlsxBuffer(): Buffer {
  const wb = xlsx.utils.book_new();
  const ws = xlsx.utils.aoa_to_sheet([
    ["Name", "Value"],
    ["Alpha", 42],
  ]);
  xlsx.utils.book_append_sheet(wb, ws, "Sheet1");
  return xlsx.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function makePersistedRef(overrides: Record<string, unknown> = {}) {
  return {
    attachmentId: "att-1",
    filename: "custom.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    size: 123,
    key: "workflow-outputs/user-1/att-1-custom.xlsx",
    s3Persisted: true,
    ...overrides,
  };
}

function makeBaseParams(
  overrides: Partial<ApplyDownloadFallbackParams> = {},
): ApplyDownloadFallbackParams {
  return {
    shouldTry: true,
    currentWorkbookPath: "/tmp/book.xlsx",
    stepIndex: 0,
    stepName: "Step One",
    userId: "user-1",
    runId: "run-1",
    defaultFilename: "default.xlsx",
    runMcpTools: {
      download_file: {
        execute: vi.fn().mockResolvedValue(makePersistedRef()),
      },
    },
    runToolSourceMap: {
      download_file: "excel-mcp",
    },
    stepServerNames: new Set(["excel-mcp"]),
    currentOutputIds: ["att-0"],
    artifact: null,
    applyPersistedOutput: vi.fn((persisted, currentIds) => ({
      currentOutputIds: [...currentIds, ...persisted.outputAttachmentIds],
      currentRows: [persisted.attachmentRow],
      stepOutputAttachmentId: persisted.attachmentRow.id,
    })),
    ...overrides,
  };
}

describe("applyDownloadFallbackIfMutated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDownloadObject.mockResolvedValue(makeValidXlsxBuffer());
  });

  it("returns null when shouldTry is false or currentWorkbookPath is null", async () => {
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({ shouldTry: false }),
      ),
    ).toBeNull();
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({ currentWorkbookPath: null }),
      ),
    ).toBeNull();
  });

  it("returns null when no executable download tool is available", async () => {
    const result = await applyDownloadFallbackIfMutated(
      makeBaseParams({
        runMcpTools: {
          other_tool: { execute: vi.fn() },
          download_file: { execute: "not-a-function" },
        },
        runToolSourceMap: {
          other_tool: "excel-mcp",
          download_file: "excel-mcp",
        },
      }),
    );
    expect(result).toBeNull();
  });

  it("resolves regex-matched download tool, reads S3 preview buffer, and applies PersistedToolFileRef", async () => {
    const execute = vi.fn().mockResolvedValue(makePersistedRef());

    const result = await applyDownloadFallbackIfMutated(
      makeBaseParams({
        runMcpTools: {
          custom_export_workbook: { execute },
        },
        runToolSourceMap: {
          custom_export_workbook: "excel-mcp",
        },
      }),
    );

    expect(execute).toHaveBeenCalledWith(
      {
        file_path: "/tmp/book.xlsx",
        path: "/tmp/book.xlsx",
      },
      expect.objectContaining({
        toolCallId: "fallback-0",
        messages: [],
      }),
    );
    expect(mockDownloadObject).toHaveBeenCalledWith(
      "workflow-outputs/user-1/att-1-custom.xlsx",
      {
        maxBytes: 50 * 1024 * 1024,
        signal: undefined,
      },
    );
    expect(result).not.toBeNull();
    expect(result?.artifact).toEqual(
      expect.objectContaining({
        id: "step-0-wb",
        type: "spreadsheet",
        title: "Step One - custom.xlsx",
      }),
    );
    expect(result?.currentOutputIds).toEqual(["att-0", "att-1"]);
  });

  it("preserves TSV values in a persisted fallback and forwards cancellation", async () => {
    const abortSignal = new AbortController().signal;
    const execute = vi.fn().mockResolvedValue(
      makePersistedRef({ filename: "report.tsv", mimeType: "application/octet-stream" }),
    );
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("Time\tError\tCount\n2025-06-01 12:34:56Z\t#N/A\t30"));
    const result = await applyDownloadFallbackIfMutated(
      makeBaseParams({ abortSignal, runMcpTools: { download_file: { execute } } }),
    );

    expect(execute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ abortSignal }));
    expect(mockDownloadObject).toHaveBeenCalledWith(expect.any(String), {
      maxBytes: 50 * 1024 * 1024,
      signal: abortSignal,
    });
    expect(result?.artifact?.content).toBe(JSON.stringify({ sheets: [
      { name: "Sheet1", data: [["Time", "Error", "Count"], ["2025-06-01 12:34:56Z", "#N/A", 30]] },
    ] }));
    expect(result?.stepOutputAttachmentId).toBe("att-1");
  });

  it("returns null when download tool does not return a valid PersistedToolFileRef", async () => {
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({
          runMcpTools: {
            download_file: { execute: vi.fn().mockResolvedValue(null) },
          },
        }),
      ),
    ).toBeNull();
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({
          runMcpTools: {
            download_file: {
              execute: vi.fn().mockResolvedValue({ file_content: "raw" }),
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({
          runMcpTools: {
            download_file: {
              execute: vi
                .fn()
                .mockResolvedValue({ s3Persisted: true, attachmentId: 123 }),
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it("falls back to defaultFilename when ref.filename is empty", async () => {
    const result = await applyDownloadFallbackIfMutated(
      makeBaseParams({
        runMcpTools: {
          download_file: {
            execute: vi.fn().mockResolvedValue(makePersistedRef({ filename: "" })),
          },
        },
      }),
    );
    expect(result?.currentRows[0]?.name).toBe("default.xlsx");
  });

  it("keeps existing params.artifact without downloading S3 preview", async () => {
    const existingArtifact = {
      id: "existing",
      type: "spreadsheet",
      content: "{}",
    };

    const result = await applyDownloadFallbackIfMutated(
      makeBaseParams({ artifact: existingArtifact }),
    );
    expect(result?.artifact).toBe(existingArtifact);
    expect(mockDownloadObject).not.toHaveBeenCalled();
  });

  it("logs warning and returns null artifact when workbook parsing fails", async () => {
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("PK\x03\x04corrupt"));

    const result = await applyDownloadFallbackIfMutated(makeBaseParams());
    expect(mockLog.warn).toHaveBeenCalledWith(
      "Failed to build spreadsheet artifact from downloaded workbook",
      expect.objectContaining({ stepIndex: 0 }),
    );
    expect(result?.artifact).toBeNull();
  });

  it("catches Error and non-Error rejections from downloadTool.execute", async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockRejectedValueOnce("string failure");

    const params = makeBaseParams({
      runMcpTools: { download_file: { execute } },
    });

    expect(await applyDownloadFallbackIfMutated(params)).toBeNull();
    expect(mockLog.warn).toHaveBeenCalledWith(
      "download_file fallback persistence failed",
      expect.objectContaining({ error: "network down" }),
    );

    expect(await applyDownloadFallbackIfMutated(params)).toBeNull();
    expect(mockLog.warn).toHaveBeenCalledWith(
      "download_file fallback persistence failed",
      expect.objectContaining({ error: "string failure" }),
    );
  });

  it("rejects prefixed ZIP / oversized ZIP payloads via assertZipBufferWithinBounds before xlsx.read", async () => {
    const prefixedZip = Buffer.concat([
      Buffer.from("GARBAGE"),
      makeValidXlsxBuffer(),
    ]);
    mockDownloadObject.mockResolvedValueOnce(prefixedZip);

    const result = await applyDownloadFallbackIfMutated(makeBaseParams());
    expect(result?.artifact).toBeNull();
    expect(mockLog.warn).toHaveBeenCalledWith(
      "Failed to build spreadsheet artifact from downloaded workbook",
      expect.objectContaining({ stepIndex: 0 }),
    );
  });

  it("skips download fallback when tool is excluded from enforcedTools or gated by user-approval", async () => {
    const execute = vi.fn().mockResolvedValue(makePersistedRef());
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({
          runMcpTools: { download_file: { execute } },
          enforcedTools: {},
        }),
      ),
    ).toBeNull();
    expect(
      await applyDownloadFallbackIfMutated(
        makeBaseParams({
          runMcpTools: { download_file: { execute } },
          approvalMap: { download_file: "user-approval" },
        }),
      ),
    ).toBeNull();
    expect(execute).not.toHaveBeenCalled();

    const controller = new AbortController();
    const okRes = await applyDownloadFallbackIfMutated(
      makeBaseParams({
        runMcpTools: { download_file: { execute } },
        abortSignal: controller.signal,
      }),
    );
    expect(okRes).not.toBeNull();
    expect(execute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ abortSignal: controller.signal }),
    );
  });
});
