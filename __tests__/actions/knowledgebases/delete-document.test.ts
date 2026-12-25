const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  c.select = vi.fn().mockImplementation(() => c);
  c.from = vi.fn().mockImplementation(() => c);
  c.delete = vi.fn().mockImplementation(() => c);
  c.where = vi.fn();
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));
const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-1" },
  }),
);
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const mockDeleteObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: mockDeleteObject,
  deleteObjects: vi.fn(async (keys: string[]) => {
    await Promise.allSettled(keys.map((key) => mockDeleteObject(key)));
  }),
}));

const mockDeletePointsByDocumentId = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({
  deletePointsByDocumentId: mockDeletePointsByDocumentId,
}));

const mockSyncKnowledgebaseIndexStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/ingest", () => ({
  syncKnowledgebaseIndexStatus: mockSyncKnowledgebaseIndexStatus,
}));

vi.mock("@/lib/inngest/client", () => ({
  inngest: { send: vi.fn().mockResolvedValue(undefined) },
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDocument } from "@/actions/knowledgebases/delete-document";

describe("deleteDocument", () => {
  const KB_ID = "11111111-1111-4111-8111-111111111111";
  const DOC_ID = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteObject.mockResolvedValue(undefined);
    mockDeletePointsByDocumentId.mockResolvedValue(undefined);
    chainable.where
      .mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: "kb/kb-1/doc-1/scan.pdf",
          mimeType: "application/pdf",
          status: "ready",
        },
      ])
      .mockResolvedValueOnce(undefined);
  });

  it("deletes both the original S3 object and its .extracted.md sidecar", async () => {
    const result = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(mockDeleteObject).toHaveBeenCalledWith("kb/kb-1/doc-1/scan.pdf");
    expect(mockDeleteObject).toHaveBeenCalledWith(
      "kb/kb-1/doc-1/scan.pdf.extracted.md",
    );
  });

  it("does not fail if deleting the OCR sidecar throws", async () => {
    mockDeleteObject
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("S3 error"));

    const result = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("does not fail if deleting the OCR sidecar rejects with a non-Error value", async () => {
    mockDeleteObject
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce("S3 string error");

    const result = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
    expect(result).toEqual({ ok: true, value: undefined });
  });

  it("returns access error when caller lacks update access on the KB", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });

    const result = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
    expect(result).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
  });

  it("skips sidecar deletion for non-PDF documents", async () => {
    chainable.where
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: "kb/kb-1/doc-1/notes.txt",
          mimeType: "text/plain",
          status: "ready",
        },
      ])
      .mockResolvedValueOnce(undefined);

    const result = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(mockDeleteObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject).toHaveBeenCalledWith("kb/kb-1/doc-1/notes.txt");
  });
});
