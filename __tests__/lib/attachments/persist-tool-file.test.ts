import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_SPREADSHEET_SIZE_BYTES,
} from "@/config/attachments";

const mockInsertValues = vi.hoisted(() => vi.fn());
const mockDeleteWhere = vi.hoisted(() => vi.fn());
const mockUploadObject = vi.hoisted(() => vi.fn());
const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock("@/drizzle/db", () => {
  const tx = {
    insert: vi.fn(() => ({ values: mockInsertValues })),
  };
  return {
    db: {
      insert: vi.fn(() => ({ values: mockInsertValues })),
      delete: vi.fn(() => ({ where: mockDeleteWhere })),
      transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    },
  };
});

vi.mock("@/lib/storage/upload-object", () => ({
  uploadObject: mockUploadObject,
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

const mockLockAndCheck = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("@/lib/storage/storage-quota", () => ({
  lockAndCheckGlobalStorage: mockLockAndCheck,
}));

import {
  buildPersistedFileRef,
  persistToolFile,
} from "@/lib/attachments/persist-tool-file";

describe("buildPersistedFileRef", () => {
  it("builds a slim ref with and without file_path", () => {
    expect(
      buildPersistedFileRef({
        attachmentId: "att-1",
        filename: "report.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: 1024,
        key: "agent-outputs/u1/att-1-report.xlsx",
        filePath: "/tmp/report.xlsx",
      }),
    ).toEqual({
      attachmentId: "att-1",
      filename: "report.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: 1024,
      key: "agent-outputs/u1/att-1-report.xlsx",
      file_path: "/tmp/report.xlsx",
      s3Persisted: true,
    });

    const withoutPath = buildPersistedFileRef({
      attachmentId: "att-2",
      filename: "img.png",
      mimeType: "image/png",
      size: 512,
      key: "agent-outputs/u1/att-2-img.png",
    });
    expect(withoutPath.file_path).toBeUndefined();
    expect(withoutPath.s3Persisted).toBe(true);
  });
});

describe("persistToolFile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
    mockUploadObject.mockResolvedValue(undefined);
  });

  it("persists a chat agent file with messageId null and agent-outputs prefix", async () => {
    const fileBuffer = Buffer.from("hello spreadsheet");
    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer,
      filename: "Q4 Report (Final).xlsx",
      s3Prefix: "agent-outputs",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.key).toMatch(/^agent-outputs\/user-1\/.+-Q4_Report_Final_.xlsx$/);
    expect(result.attachmentRow).toMatchObject({
      userId: "user-1",
      messageId: null,
      workflowRunId: null,
      name: "Q4_Report_Final_.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: fileBuffer.length,
      key: result.key,
      extractedText: null,
    });
    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    expect(mockUploadObject).toHaveBeenCalledWith(
      result.key,
      fileBuffer,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  });

  it("persists a chat agent file linked to an explicit messageId", async () => {
    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat", messageId: "msg-1" },
      fileBuffer: Buffer.from("data"),
      filename: "out.unknownext",
      s3Prefix: "agent-outputs",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.attachmentRow.messageId).toBe("msg-1");
    expect(result.attachmentRow.mimeType).toBe("application/octet-stream");
  });

  it("persists a workflow file with workflowRunId and explicit mimeType", async () => {
    const result = await persistToolFile({
      userId: "user-2",
      owner: { kind: "workflow", runId: "run-9" },
      fileBuffer: Buffer.from("pdf-bytes"),
      filename: "report.pdf",
      mimeType: "application/pdf",
      s3Prefix: "workflow-outputs",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.attachmentRow).toMatchObject({
      userId: "user-2",
      messageId: null,
      workflowRunId: "run-9",
      name: "report.pdf",
      mimeType: "application/pdf",
    });
    expect(result.key).toMatch(/^workflow-outputs\/user-2\/.+-report.pdf$/);
  });

  it("allows agent-outputs images up to MAX_DOCUMENT_SIZE_BYTES and rejects larger ones as oversized", async () => {
    const mediumImage = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1024);
    const allowed = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: mediumImage,
      filename: "chart.png",
      mimeType: "image/png",
      s3Prefix: "agent-outputs",
    });
    expect(allowed.ok).toBe(true);

    vi.clearAllMocks();
    const hugeImage = Buffer.alloc(MAX_DOCUMENT_SIZE_BYTES + 1);
    const rejected = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: hugeImage,
      filename: "huge.png",
      mimeType: "image/png",
      s3Prefix: "agent-outputs",
    });
    expect(rejected).toEqual({ ok: false, reason: "oversized" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
    expect(mockLog.warn).toHaveBeenCalled();
  });

  it("rejects workflow-outputs images exceeding MAX_IMAGE_SIZE_BYTES as oversized", async () => {
    const bigWorkflowImage = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1);
    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "workflow", runId: "run-1" },
      fileBuffer: bigWorkflowImage,
      filename: "huge.png",
      mimeType: "image/png",
      s3Prefix: "workflow-outputs",
    });
    expect(result).toEqual({ ok: false, reason: "oversized" });
  });

  it("returns oversized when non-image exceeds MAX_SPREADSHEET_SIZE_BYTES", async () => {
    const bigFile = Buffer.alloc(MAX_SPREADSHEET_SIZE_BYTES + 1);
    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: bigFile,
      filename: "huge.xlsx",
      s3Prefix: "agent-outputs",
    });

    expect(result).toEqual({ ok: false, reason: "oversized" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
  });

  it("deletes DB row and returns storage_error when S3 upload fails", async () => {
    mockUploadObject.mockRejectedValueOnce(new Error("S3 down"));

    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: Buffer.from("ok"),
      filename: "a.csv",
      s3Prefix: "agent-outputs",
    });

    expect(result).toEqual({ ok: false, reason: "storage_error" });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockLog.warn).toHaveBeenCalled();
  });

  it("returns storage_error and logs stringified error for non-Error throws", async () => {
    mockInsertValues.mockRejectedValueOnce("db failure");

    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: Buffer.from("ok"),
      filename: "a.txt",
      s3Prefix: "agent-outputs",
    });

    expect(result).toEqual({ ok: false, reason: "storage_error" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockLog.warn).toHaveBeenCalled();
  });

  it("returns storage_limit_exceeded without uploading when global storage is full", async () => {
    mockLockAndCheck.mockResolvedValueOnce(false);
    const result = await persistToolFile({
      userId: "user-1",
      owner: { kind: "chat" },
      fileBuffer: Buffer.from("ok"),
      filename: "blocked.txt",
      s3Prefix: "agent-outputs",
    });

    expect(result).toEqual({ ok: false, reason: "storage_limit_exceeded" });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
  });
});
