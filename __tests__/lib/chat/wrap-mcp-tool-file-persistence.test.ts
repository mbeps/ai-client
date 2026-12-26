import type { ToolExecutionOptions, ToolSet } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPersistToolFile = vi.hoisted(() => vi.fn());

vi.mock("@/lib/attachments/persist-tool-file", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/attachments/persist-tool-file")>();
  return {
    ...actual,
    persistToolFile: mockPersistToolFile,
  };
});

import { wrapToolMapWithFilePersistence } from "@/lib/chat/wrap-mcp-tool-file-persistence";

const VALID_BASE64 = "UEsDBBQAAAAIAExampleBase64Payload123456789==";
const TOOL_OPTS: ToolExecutionOptions<undefined> = {
  toolCallId: "tc-1",
  messages: [],
  context: undefined,
};

function makeTool(execute?: (...args: unknown[]) => Promise<unknown>) {
  return {
    description: "test tool",
    inputSchema: { type: "object" },
    ...(execute ? { execute } : {}),
  } as unknown as ToolSet[string];
}

describe("wrapToolMapWithFilePersistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("leaves tools without execute, staging tools, and internal tools untouched", async () => {
    const noExec = makeTool();
    const uploadExec = vi.fn().mockResolvedValue({ file_content: VALID_BASE64 });
    const internalExec = vi.fn().mockResolvedValue({ file_content: VALID_BASE64 });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        no_exec: noExec,
        upload_file: makeTool(uploadExec),
        manage_artifact: makeTool(internalExec),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    expect(wrapped.no_exec).toBe(noExec);
    await wrapped.upload_file.execute!({}, TOOL_OPTS);
    await wrapped.manage_artifact.execute!({}, TOOL_OPTS);
    expect(mockPersistToolFile).not.toHaveBeenCalled();
  });

  it("passes through non-binary and error tool results untouched", async () => {
    const errorExec = vi.fn().mockResolvedValue({
      error: "boom",
      file_content: VALID_BASE64,
    });
    const textExec = vi.fn().mockResolvedValue({ status: "ok", rows: 5 });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        fail_tool: makeTool(errorExec),
        read_sheet: makeTool(textExec),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    expect(await wrapped.fail_tool.execute!({}, TOOL_OPTS)).toEqual({
      error: "boom",
      file_content: VALID_BASE64,
    });
    expect(await wrapped.read_sheet.execute!({}, TOOL_OPTS)).toEqual({
      status: "ok",
      rows: 5,
    });
    expect(mockPersistToolFile).not.toHaveBeenCalled();
  });

  it("persists binary payloads to S3 and returns a slim PersistedToolFileRef", async () => {
    const stagedAttachmentIds: string[] = [];
    const stagedAttachmentKeys: string[] = [];
    mockPersistToolFile.mockResolvedValueOnce({
      ok: true,
      attachmentRow: {
        id: "att-123",
        userId: "user-1",
        messageId: null,
        workflowRunId: null,
        name: "report.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: 32,
        key: "agent-outputs/user-1/att-123-report.xlsx",
        extractedText: null,
        createdAt: new Date(),
      },
      key: "agent-outputs/user-1/att-123-report.xlsx",
    });

    const downloadExec = vi.fn().mockResolvedValue({
      file_content: VALID_BASE64,
      filename: "report.xlsx",
      file_path: "/tmp/report.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const wrapped = wrapToolMapWithFilePersistence(
      { download_file: makeTool(downloadExec) },
      {
        userId: "user-1",
        stagedAttachmentIds,
        stagedAttachmentKeys,
      },
    );

    const out = await wrapped.download_file.execute!(
      { file_path: "/tmp/report.xlsx" },
      TOOL_OPTS,
    );

    expect(out).toEqual({
      attachmentId: "att-123",
      filename: "report.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: 32,
      key: "agent-outputs/user-1/att-123-report.xlsx",
      file_path: "/tmp/report.xlsx",
      s3Persisted: true,
    });
    expect(stagedAttachmentIds).toEqual(["att-123"]);
    expect(stagedAttachmentKeys).toEqual([
      "agent-outputs/user-1/att-123-report.xlsx",
    ]);
    expect(mockPersistToolFile).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        owner: { kind: "chat", messageId: null },
        filename: "report.xlsx",
        s3Prefix: "agent-outputs",
      }),
    );
  });

  it("decodes URL-safe base64url payloads without corrupting - and _ bytes", async () => {
    const original = Buffer.from([
      0xfb, 0xff, 0xfe, 0x00, 0x3e, 0x3f, 0xfa, 0xfe, 0x11, 0x22, 0x33, 0x44,
      0x55, 0x66, 0x77, 0x88, 0x99, 0xaa,
    ]);
    const base64url = original.toString("base64url");
    expect(base64url).toMatch(/[-_]/);

    mockPersistToolFile.mockResolvedValueOnce({
      ok: true,
      attachmentRow: {
        id: "att-url",
        userId: "user-1",
        messageId: null,
        workflowRunId: null,
        name: "raw.bin",
        mimeType: "application/octet-stream",
        size: original.length,
        key: "agent-outputs/user-1/att-url-raw.bin",
        extractedText: null,
        createdAt: new Date(),
      },
      key: "agent-outputs/user-1/att-url-raw.bin",
    });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        export_bin: makeTool(
          vi.fn().mockResolvedValue({
            file_content: base64url,
            filename: "raw.bin",
          }),
        ),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    await wrapped.export_bin.execute!({}, TOOL_OPTS);
    const callArg = mockPersistToolFile.mock.calls[0][0] as {
      fileBuffer: Buffer;
    };
    expect(callArg.fileBuffer.equals(original)).toBe(true);
  });

  it("returns structured oversized error without decoding when extractor flags oversized base64", async () => {
    const hugeBase64 = "A".repeat(70_000_000);
    const wrapped = wrapToolMapWithFilePersistence(
      {
        export_bin: makeTool(
          vi.fn().mockResolvedValue({
            file_content: hugeBase64,
            filename: "huge.xlsx",
          }),
        ),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    const out = await wrapped.export_bin.execute!({}, TOOL_OPTS);
    expect(out).toEqual({
      error: "Generated file exceeds the maximum allowed size",
      reason: "oversized",
      filename: "huge.xlsx",
    });
    expect(mockPersistToolFile).not.toHaveBeenCalled();

    const wrappedNoName = wrapToolMapWithFilePersistence(
      {
        export_bin: makeTool(
          vi.fn().mockResolvedValue({ file_content: hugeBase64 }),
        ),
      },
      { userId: "user-1", stagedAttachmentIds: [], stagedAttachmentKeys: [] },
    );
    expect(await wrappedNoName.export_bin.execute!({}, TOOL_OPTS)).toEqual({
      error: "Generated file exceeds the maximum allowed size",
      reason: "oversized",
      filename: "export_bin-output.bin",
    });
  });

  it("falls back to toolName-output.bin and args path when filename/file_path omitted in result", async () => {
    mockPersistToolFile.mockResolvedValueOnce({
      ok: true,
      attachmentRow: {
        id: "att-456",
        userId: "user-1",
        messageId: null,
        workflowRunId: null,
        name: "export_bin-output.bin",
        mimeType: "application/octet-stream",
        size: 16,
        key: "agent-outputs/user-1/att-456-export_bin-output.bin",
        extractedText: null,
        createdAt: new Date(),
      },
      key: "agent-outputs/user-1/att-456-export_bin-output.bin",
    });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        export_bin: makeTool(
          vi.fn().mockResolvedValue({ file_content: VALID_BASE64 }),
        ),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    const out = await wrapped.export_bin.execute!(null, TOOL_OPTS);
    expect(out).toMatchObject({
      attachmentId: "att-456",
      filename: "export_bin-output.bin",
      s3Persisted: true,
    });
    expect((out as Record<string, unknown>).file_path).toBeUndefined();
  });

  it("returns distinct error messages for oversized, storage_limit_exceeded, and storage_error failures", async () => {
    mockPersistToolFile
      .mockResolvedValueOnce({ ok: false, reason: "storage_error" })
      .mockResolvedValueOnce({ ok: false, reason: "oversized" })
      .mockResolvedValueOnce({ ok: false, reason: "storage_limit_exceeded" });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        download_file: makeTool(
          vi.fn().mockResolvedValue({
            file_content: VALID_BASE64,
            filename: "huge.xlsx",
          }),
        ),
      },
      {
        userId: "user-1",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    expect(await wrapped.download_file.execute!({}, TOOL_OPTS)).toEqual({
      error: "Failed to save generated file to storage",
      reason: "storage_error",
      filename: "huge.xlsx",
    });
    expect(await wrapped.download_file.execute!({}, TOOL_OPTS)).toEqual({
      error: "Generated file exceeds the maximum allowed size",
      reason: "oversized",
      filename: "huge.xlsx",
    });
    expect(await wrapped.download_file.execute!({}, TOOL_OPTS)).toEqual({
      error: "Storage limit reached. Free up space in Settings > Storage.",
      reason: "storage_limit_exceeded",
      filename: "huge.xlsx",
    });
  });

  it("supports workflow owner and workflow-outputs s3Prefix", async () => {
    mockPersistToolFile.mockResolvedValueOnce({
      ok: true,
      attachmentRow: {
        id: "att-wf-1",
        userId: "user-1",
        messageId: null,
        workflowRunId: "run-99",
        name: "result.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: 64,
        key: "workflow-outputs/user-1/att-wf-1-result.xlsx",
        extractedText: null,
        createdAt: new Date(),
      },
      key: "workflow-outputs/user-1/att-wf-1-result.xlsx",
    });

    const wrapped = wrapToolMapWithFilePersistence(
      {
        download_file: makeTool(
          vi.fn().mockResolvedValue({
            file_content: VALID_BASE64,
            filename: "result.xlsx",
          }),
        ),
      },
      {
        userId: "user-1",
        owner: { kind: "workflow", runId: "run-99" },
        s3Prefix: "workflow-outputs",
        stagedAttachmentIds: [],
        stagedAttachmentKeys: [],
      },
    );

    const out = await wrapped.download_file.execute!({}, TOOL_OPTS);
    expect(mockPersistToolFile).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        owner: { kind: "workflow", runId: "run-99" },
        s3Prefix: "workflow-outputs",
      }),
    );
    expect(out).toMatchObject({
      attachmentId: "att-wf-1",
      s3Persisted: true,
    });
  });
});
