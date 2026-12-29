// ── env must be mocked before any module that reads it ──────────────────────
const mockEnv = vi.hoisted(() => ({
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "test-secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  S3_ENDPOINT: "http://localhost:9000",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY: "test",
  S3_SECRET_KEY: "test",
  S3_BUCKET: "test-bucket",
  POSTMARK_SERVER_TOKEN: "test-token",
  POSTMARK_FROM_EMAIL: "noreply@example.com",
  NODE_ENV: "test",
  RAG_MODE: "hybrid" as "hybrid" | "vector" | "file_read",
}));

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "where",
    "delete",
    "insert",
    "values",
    "update",
    "set",
    "returning",
    "orderBy",
    "limit",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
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

const { deleteObjectMock, deleteObjectsMock } = vi.hoisted(() => {
  const deleteObjectMock = vi.fn();
  return {
    deleteObjectMock,
    deleteObjectsMock: vi.fn(async (keys: readonly string[]) => {
      await Promise.allSettled(keys.map((key) => deleteObjectMock(key)));
    }),
  };
});
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: deleteObjectMock,
  deleteObjects: deleteObjectsMock,
}));

const syncKbStatusMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/ingest", () => ({
  syncKnowledgebaseIndexStatus: syncKbStatusMock,
}));

const findOwnedEnabledModelMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/providers/find-owned-enabled-model", () => ({
  findOwnedEnabledModel: findOwnedEnabledModelMock,
}));

const resolveEmbeddingMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/providers/resolve-embedding-provider", () => ({
  resolveEmbeddingProvider: resolveEmbeddingMock,
}));

const deletePointsByDocMock = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({ deletePointsByDocumentId: deletePointsByDocMock }));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createKnowledgebase } from "@/actions/knowledgebases/create-knowledgebase";
import { deleteDocument } from "@/actions/knowledgebases/delete-document";
import { listDocuments } from "@/actions/knowledgebases/list-documents";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { ERROR_CODE } from "@/lib/error/error-code";
import { inngest } from "@/lib/inngest/client";

const KB_ID = "44444444-4444-4444-8444-444444444444";
const DOC_ID = "33333333-3333-4333-8333-333333333333";

describe("knowledgebase documents and CRUD actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "hybrid";
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.orderBy.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    deleteObjectMock.mockResolvedValue(undefined);
    syncKbStatusMock.mockResolvedValue(undefined);
    findOwnedEnabledModelMock.mockResolvedValue({ id: "33333333-3333-4333-8333-333333333333" });
    resolveEmbeddingMock.mockResolvedValue({});
  });

  describe("deleteDocument", () => {
    it("deletes S3 object and DB row when document is owned by user", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "ready",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });

      expect(inngest.send).toHaveBeenCalledWith({
        name: "knowledgebase/document.cancel",
        data: { documentId: DOC_ID },
      });
      expect(deleteObjectMock).toHaveBeenCalledWith(
        `kb/${KB_ID}/${DOC_ID}/test.pdf`,
      );
      expect(chainable.delete).toHaveBeenCalled();
      expect(syncKbStatusMock).not.toHaveBeenCalled();
    });

    it("syncs KB index status when deleting a processing or pending document", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "processing",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });
      expect(syncKbStatusMock).toHaveBeenCalledWith(KB_ID);
    });

    it("logs warning and still resolves when deleteObject fails", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "pending",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      deleteObjectMock.mockRejectedValueOnce(new Error("S3 error"));

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });
      expect(syncKbStatusMock).toHaveBeenCalledWith(KB_ID);
    });

    it("handles non-Error thrown by deleteObject gracefully", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "ready",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      deleteObjectMock.mockRejectedValueOnce("String S3 error");

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });
    });

    it("throws 'Not Found' when document does not exist or not owned by user", async () => {
      chainable.where.mockResolvedValueOnce([]);

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("NOT_FOUND");
      }
    });

    it("logs warning and still resolves when deletePointsByDocumentId fails with Error", async () => {
      chainable.where.mockResolvedValueOnce([
        { id: DOC_ID, kbId: KB_ID, s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf` },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      deletePointsByDocMock.mockRejectedValueOnce(new Error("Qdrant failure"));

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });
    });

    it("handles non-Error thrown by deletePointsByDocumentId gracefully", async () => {
      chainable.where.mockResolvedValueOnce([
        { id: DOC_ID, kbId: KB_ID, s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf` },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      deletePointsByDocMock.mockRejectedValueOnce("String error");

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });
    });

    it("logs warning and still resolves when inngest.send rejects", async () => {
      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "ready",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest down"));

      const res = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res).toEqual({ ok: true, value: undefined });

      chainable.where.mockResolvedValueOnce([
        {
          id: DOC_ID,
          kbId: KB_ID,
          s3Key: `kb/${KB_ID}/${DOC_ID}/test.pdf`,
          status: "ready",
        },
      ]);
      chainable.where.mockResolvedValueOnce(undefined);
      vi.mocked(inngest.send).mockRejectedValueOnce("Inngest string error");

      const res2 = await deleteDocument({ kbId: KB_ID, documentId: DOC_ID });
      expect(res2).toEqual({ ok: true, value: undefined });
    });
  });

  describe("listDocuments", () => {
    it("returns documents when KB is owned by user", async () => {
      chainable.where
        .mockReturnValueOnce(chainable)
        .mockResolvedValueOnce([]);
      const mockDocs = [{ id: DOC_ID, name: "file.pdf" }];
      chainable.orderBy.mockReturnValueOnce(chainable);
      chainable.limit.mockResolvedValueOnce(mockDocs);

      const result = await listDocuments(KB_ID);
      expect(result).toEqual({
        ok: true,
        value: [{ ...mockDocs[0], relationCount: 0 }],
      });
    });

    it("throws 'Not Found' when KB does not exist or not owned by user", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });

      const result = await listDocuments(KB_ID);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("createKnowledgebase", () => {
    it("creates a knowledgebase after validating embedding provider", async () => {
      const createdKb = { id: KB_ID, name: "New KB", description: "Desc" };
      chainable.returning.mockResolvedValueOnce([createdKb]);

      const result = await createKnowledgebase({
        name: "New KB",
        description: "Desc",
      });

      expect(resolveEmbeddingMock).toHaveBeenCalledWith("user-1");
      expect(result).toEqual({ ok: true, value: createdKb });
    });

    it("creates a knowledgebase with null description when omitted", async () => {
      const createdKb = { id: KB_ID, name: "New KB", description: null };
      chainable.returning.mockResolvedValueOnce([createdKb]);

      const result = await createKnowledgebase({
        name: "New KB",
      });

      expect(result).toEqual({ ok: true, value: createdKb });
    });

    it("skips resolveEmbeddingProvider when RAG_MODE is file_read", async () => {
      mockEnv.RAG_MODE = "file_read";
      const createdKb = { id: KB_ID, name: "File Read KB", description: null };
      chainable.returning.mockResolvedValueOnce([createdKb]);

      const result = await createKnowledgebase({
        name: "File Read KB",
      });

      expect(resolveEmbeddingMock).not.toHaveBeenCalled();
      expect(result).toEqual({ ok: true, value: createdKb });
    });

    it("returns INVALID_INPUT when input fails schema validation", async () => {
      const result = await createKnowledgebase({
        name: "",
      });

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.INVALID_INPUT }),
      });
      expect(chainable.insert).not.toHaveBeenCalled();
    });

    it("returns AppException error when resolveEmbeddingProvider throws AppException", async () => {
      resolveEmbeddingMock.mockRejectedValueOnce(
        new AppException({
          code: ERROR_CODE.PROVIDER_NOT_CONFIGURED,
          message: "No embedding provider configured",
        }),
      );

      const result = await createKnowledgebase({
        name: "New KB",
      });

      expect(result).toEqual({
        ok: false,
        error: {
          code: ERROR_CODE.PROVIDER_NOT_CONFIGURED,
          message: "No embedding provider configured",
        },
      });
    });

    it("returns a corrupted provider key failure without creating the knowledge base", async () => {
      resolveEmbeddingMock.mockRejectedValueOnce(
        new ProviderKeyCorruptedError("Embedding provider key is unreadable"),
      );

      await expect(createKnowledgebase({ name: "New KB" })).resolves.toMatchObject({
        ok: false,
        error: { code: ERROR_CODE.PROVIDER_KEY_CORRUPTED },
      });
      expect(chainable.insert).not.toHaveBeenCalled();
    });

    it("maps generic errors from resolveEmbeddingProvider via toAppError", async () => {
      resolveEmbeddingMock.mockRejectedValueOnce(new Error("Embedding failure"));

      const result = await createKnowledgebase({
        name: "New KB",
      });

      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: ERROR_CODE.INTERNAL,
          message: expect.any(String),
        }),
      });
    });
  });

  describe("updateKnowledgebase", () => {
    it("updates name and description", async () => {
      const updatedKb = { id: KB_ID, name: "Updated KB", description: "Updated" };
      chainable.returning.mockResolvedValueOnce([updatedKb]);

      const result = await updateKnowledgebase(KB_ID, {
        name: "Updated KB",
        description: "Updated",
      });

      expect(result).toEqual({ ok: true, value: updatedKb });
    });

    it("updates without description when only name provided", async () => {
      const updatedKb = { id: KB_ID, name: "Updated KB", description: "Existing" };
      chainable.returning.mockResolvedValueOnce([updatedKb]);

      const result = await updateKnowledgebase(KB_ID, {
        name: "Updated KB",
      });

      expect(result).toEqual({ ok: true, value: updatedKb });
    });

    it("updates without name when only description provided", async () => {
      const updatedKb = { id: KB_ID, name: "Existing", description: "New desc" };
      chainable.returning.mockResolvedValueOnce([updatedKb]);

      const result = await updateKnowledgebase(KB_ID, {
        description: "New desc",
      });

      expect(result).toEqual({ ok: true, value: updatedKb });
    });

    it("updates metadataModelId when an owned enabled chat model UUID is provided and calls requireSession once", async () => {
      const modelUuid = "33333333-3333-4333-8333-333333333333";
      const updatedKb = {
        id: KB_ID,
        name: "Existing",
        description: "Existing",
        metadataModelId: modelUuid,
      };
      findOwnedEnabledModelMock.mockResolvedValueOnce({ id: modelUuid });
      chainable.returning.mockResolvedValueOnce([updatedKb]);

      const result = await updateKnowledgebase(KB_ID, {
        metadataModelId: modelUuid,
      });

      expect(result).toEqual({ ok: true, value: updatedKb });
      expect(findOwnedEnabledModelMock).toHaveBeenCalledWith(
        "user-1",
        modelUuid,
        ["chat", "both"],
      );
      expect(requireSession).toHaveBeenCalledTimes(1);
    });

    it("clears metadataModelId when null is passed", async () => {
      const updatedKb = {
        id: KB_ID,
        name: "Existing",
        description: "Existing",
        metadataModelId: null,
      };
      chainable.returning.mockResolvedValueOnce([updatedKb]);

      const result = await updateKnowledgebase(KB_ID, {
        metadataModelId: null,
      });

      expect(result).toEqual({ ok: true, value: updatedKb });
      expect(findOwnedEnabledModelMock).not.toHaveBeenCalled();
    });

    it("fails with NOT_FOUND when metadataModelId is disabled or not an owned chat model", async () => {
      const modelUuid = "33333333-3333-4333-8333-333333333333";
      findOwnedEnabledModelMock.mockResolvedValueOnce(null);

      const result = await updateKnowledgebase(KB_ID, {
        metadataModelId: modelUuid,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
        expect(result.error.message).toBe("Not Found");
      }
      expect(chainable.update).not.toHaveBeenCalled();
    });

    it("validates KB UUID and payload before calling requireSession", async () => {
      const badIdRes = await updateKnowledgebase("not-a-uuid", { name: "X" });
      expect(badIdRes.ok).toBe(false);
      if (!badIdRes.ok) {
        expect(badIdRes.error.code).toBe("INVALID_INPUT");
      }
      expect(requireSession).not.toHaveBeenCalled();

      const badBodyRes = await updateKnowledgebase(KB_ID, { name: "" });
      expect(badBodyRes.ok).toBe(false);
      if (!badBodyRes.ok) {
        expect(badBodyRes.error.code).toBe("INVALID_INPUT");
      }
      expect(requireSession).not.toHaveBeenCalled();

      const emptyRes = await updateKnowledgebase(KB_ID, {});
      expect(emptyRes.ok).toBe(false);
      if (!emptyRes.ok) {
        expect(emptyRes.error.code).toBe("INVALID_INPUT");
      }
      expect(requireSession).not.toHaveBeenCalled();
    });

    it("returns NOT_FOUND when KB does not exist or is not owned by user", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });

      const result = await updateKnowledgebase(KB_ID, { name: "New Name" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });

    it("returns FORBIDDEN when editor attempts to update owner-only metadataModelId", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-1" },
      });

      const result = await updateKnowledgebase(KB_ID, {
        metadataModelId: "33333333-3333-4333-8333-333333333333",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("FORBIDDEN");
      }
    });

    it("returns NOT_FOUND when update returns no row", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const result = await updateKnowledgebase(KB_ID, { name: "New Name" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });
});
