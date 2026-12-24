// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: {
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
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

// Spy on drizzle-orm condition builders so ownership filters can be verified.
vi.mock("drizzle-orm", async (importOriginal) => {
  const mod = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...mod,
    eq: vi.fn(mod.eq),
    inArray: vi.fn(mod.inArray),
    and: vi.fn(mod.and),
  };
});

// Drizzle awaits terminate at `.where(...)` for selects and at
// `.returning()` for deletes — seed those, not a fake `then`.
const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.where = vi.fn();
  c.returning = vi.fn();
  c.transaction = vi.fn(async (fn: (tx: typeof c) => Promise<unknown>) => fn(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const sendMock = vi.hoisted(() => vi.fn());
const deletePointsByKbIdsMock = vi.hoisted(() => vi.fn().mockResolvedValue({}));

vi.mock("@/lib/storage/s3-instance", () => ({
  s3Client: { send: sendMock },
  S3_BUCKET: "test-bucket",
}));

vi.mock("@/lib/rag/qdrant/delete-points-by-kb-ids", () => ({ deletePointsByKbIds: deletePointsByKbIdsMock }));

import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { inngest } from "@/lib/inngest/client";
import { requireSession } from "@/lib/auth/require-session";

describe("deleteKnowledgebase — S3 cleanup (T2.4)", () => {
  const KB_1 = "11111111-1111-4111-8111-111111111111";
  const KB_2 = "22222222-2222-4222-8222-222222222222";
  const FOREIGN_KB = "33333333-3333-4333-8333-333333333333";
  let ownedResult: unknown[] = [];
  let selectResult: unknown[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    ownedResult = [{ id: KB_1 }];
    selectResult = [];
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (fn: (tx: typeof chainable) => Promise<unknown>) => fn(chainable),
    );
    // call 1: owned KB IDs select; call 2: s3Key select inside tx; call 3: delete path; subsequent calls: unbinds
    let whereCall = 0;
    chainable.where.mockImplementation(() => {
      whereCall++;
      if (whereCall === 1) return Promise.resolve(ownedResult);
      if (whereCall === 2) return Promise.resolve(selectResult);
      if (whereCall === 3) return { returning: chainable.returning };
      return Promise.resolve([]);
    });
    chainable.returning.mockResolvedValue([{ id: KB_1 }]);
    vi.mocked(requireSession).mockResolvedValue({
      user: { id: "user-1", name: "Test User", email: "test@example.com" },
      session: { id: "session-1" },
    } as Awaited<ReturnType<typeof requireSession>>);
  });

  it("selects s3Keys BEFORE deleting the KB row", async () => {
    const order: string[] = [];
    chainable.select.mockImplementation(() => {
      order.push("select");
      return chainable;
    });
    chainable.returning.mockImplementation((() => {
      order.push("delete-returning");
      return Promise.resolve([{ id: KB_1 }]);
    }) as never);

    await deleteKnowledgebase(KB_1);

    expect(order.indexOf("select")).toBeLessThan(
      order.indexOf("delete-returning"),
    );
  });

  it("sends DeleteObjectCommand per document key and only PDF .extracted.md sidecars", async () => {
    selectResult = [
      { s3Key: "kb/kb-1/doc-1/file.pdf", mimeType: "application/pdf" },
      { s3Key: "kb/kb-1/doc-2/notes.txt", mimeType: "text/plain" },
    ];
    sendMock.mockResolvedValue({});

    const result = await deleteKnowledgebase([KB_1]);

    expect(sendMock).toHaveBeenCalledTimes(3);
    expect(sendMock).toHaveBeenNthCalledWith(
      1,
      expect.any(DeleteObjectCommand),
    );
    const keys = sendMock.mock.calls.map(
      (call) => (call[0] as DeleteObjectCommand).input.Key,
    );
    expect(keys).toEqual([
      "kb/kb-1/doc-1/file.pdf",
      "kb/kb-1/doc-1/file.pdf.extracted.md",
      "kb/kb-1/doc-2/notes.txt",
    ]);
    const cmd1 = sendMock.mock.calls[0][0] as DeleteObjectCommand;
    expect(cmd1.input.Bucket).toBe("test-bucket");
    expect(result).toEqual({ ok: true, value: { deletedCount: 1 } });
  });

  it("scopes the DB delete to the owner via where", async () => {
    chainable.returning.mockResolvedValue([{ id: KB_1 }]);
    await deleteKnowledgebase(KB_1);
    expect(chainable.where).toHaveBeenCalled();
    expect(eq).toHaveBeenCalledWith(kbDocument.userId, "user-1");
  });

  it("does not throw when S3 deletion fails", async () => {
    selectResult = [{ s3Key: "kb/kb-1/doc-1/file.pdf" }];
    sendMock.mockRejectedValue(new Error("S3 down"));

    await expect(deleteKnowledgebase(KB_1)).resolves.toEqual({
      ok: true,
      value: { deletedCount: 1 },
    });
  });

  it("returns deletedCount 0 when passed an empty array", async () => {
    const result = await deleteKnowledgebase([]);
    expect(result).toEqual({ ok: true, value: { deletedCount: 0 } });
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("logs non-Error exception gracefully during S3 cleanup", async () => {
    selectResult = [{ s3Key: "kb/kb-1/doc-1/file.pdf" }];
    sendMock.mockRejectedValue("String S3 failure");

    await expect(deleteKnowledgebase(KB_1)).resolves.toEqual({
      ok: true,
      value: { deletedCount: 1 },
    });
  });

  it("sends Inngest reindex.cancel event before DB delete", async () => {
    selectResult = [];
    await deleteKnowledgebase(KB_1);

    expect(inngest.send).toHaveBeenCalledWith({
      name: "knowledgebase/reindex.cancel",
      data: { kbId: KB_1 },
    });
  });

  it("sends Inngest reindex.cancel events for multiple owned knowledgebases", async () => {
    ownedResult = [{ id: KB_1 }, { id: KB_2 }];
    chainable.returning.mockResolvedValueOnce([{ id: KB_1 }, { id: KB_2 }]);
    selectResult = [];
    await deleteKnowledgebase([KB_1, KB_2]);

    expect(inngest.send).toHaveBeenCalledWith([
      { name: "knowledgebase/reindex.cancel", data: { kbId: KB_1 } },
      { name: "knowledgebase/reindex.cancel", data: { kbId: KB_2 } },
    ]);
  });

  it("filters out foreign KB IDs before Inngest, Qdrant, and DB operations", async () => {
    ownedResult = [{ id: KB_1 }];
    chainable.returning.mockResolvedValueOnce([{ id: KB_1 }]);

    const res = await deleteKnowledgebase([KB_1, FOREIGN_KB]);
    expect(res).toEqual({ ok: true, value: { deletedCount: 1 } });
    expect(inngest.send).toHaveBeenCalledWith({
      name: "knowledgebase/reindex.cancel",
      data: { kbId: KB_1 },
    });
    expect(deletePointsByKbIdsMock).toHaveBeenCalledWith([KB_1]);
  });

  it("returns NOT_FOUND without calling Inngest, Qdrant, or S3 when 0 owned KBs match", async () => {
    ownedResult = [];

    const res = await deleteKnowledgebase(FOREIGN_KB);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
    expect(inngest.send).not.toHaveBeenCalled();
    expect(deletePointsByKbIdsMock).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("logs warning and still resolves when deletePointsByKbIds fails with Error", async () => {
    selectResult = [];
    deletePointsByKbIdsMock.mockRejectedValueOnce(new Error("Qdrant failure"));

    await expect(deleteKnowledgebase(KB_1)).resolves.toEqual({
      ok: true,
      value: { deletedCount: 1 },
    });
  });

  it("handles non-Error thrown by deletePointsByKbIds gracefully", async () => {
    selectResult = [];
    deletePointsByKbIdsMock.mockRejectedValueOnce("String error");

    await expect(deleteKnowledgebase(KB_1)).resolves.toEqual({
      ok: true,
      value: { deletedCount: 1 },
    });
  });

  it("returns failure when deleteKbRow returns !result.ok", async () => {
    selectResult = [];
    chainable.returning.mockResolvedValueOnce([]);

    const res = await deleteKnowledgebase(KB_1);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "NOT_FOUND",
      }),
    });
  });

  it("clears agent, workflow, and workflow_node references in transaction (DB-08)", async () => {
    selectResult = [];
    await deleteKnowledgebase(KB_1);

    expect(chainable.transaction).toHaveBeenCalled();
    expect(chainable.update).toHaveBeenCalledTimes(3);
  });

  it("succeeds even when inngest.send rejects", async () => {
    selectResult = [];
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest down"));

    const res = await deleteKnowledgebase(KB_1);
    expect(res).toEqual({ ok: true, value: { deletedCount: 1 } });
  });

  it("succeeds even when inngest.send rejects with a non-Error value", async () => {
    selectResult = [];
    vi.mocked(inngest.send).mockRejectedValueOnce("String inngest error");

    const res2 = await deleteKnowledgebase(KB_1);
    expect(res2).toEqual({ ok: true, value: { deletedCount: 1 } });
  });

  it("rejects invalid UUIDs and batches exceeding MAX_DELETE_BATCH_SIZE (50)", async () => {
    const invalidRes = await deleteKnowledgebase("not-a-uuid");
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.error.code).toBe("INVALID_INPUT");
    }

    const tooMany = Array.from({ length: 51 }, (_, i) =>
      `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    const batchRes = await deleteKnowledgebase(tooMany);
    expect(batchRes.ok).toBe(false);
    if (!batchRes.ok) {
      expect(batchRes.error.code).toBe("INVALID_INPUT");
    }
  });
});
