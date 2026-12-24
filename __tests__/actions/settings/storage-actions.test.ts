import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NODE_ENV: "test",
    PRESIGNED_URL_EXPIRY_SECONDS: 3600,
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

const dbSelectQueue = vi.hoisted(() => ({ queue: [] as unknown[][] }));
const dbDeleteQueue = vi.hoisted(() => ({ queue: [] as unknown[][] }));

function createSelectChain(result: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "innerJoin", "leftJoin", "where", "groupBy", "orderBy"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (
    onFulfilled: (value: unknown[]) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
}

function createDeleteChain(result: unknown[]) {
  return {
    where: vi.fn(() => ({
      returning: vi.fn(() => Promise.resolve(result)),
    })),
  };
}

const dbMock = vi.hoisted(() => ({
  select: vi.fn(() => createSelectChain(dbSelectQueue.queue.shift() ?? [])),
  delete: vi.fn(() => createDeleteChain(dbDeleteQueue.queue.shift() ?? [])),
  execute: vi.fn().mockResolvedValue({ rows: [{ used_bytes: "9500" }] }),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));

vi.mock("@/lib/storage/current-user-storage", () => ({
  isCurrentUserStorageFull: vi.fn().mockResolvedValue(false),
}));
const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

const sweepMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: sweepMock,
}));

const cleanupDocsMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/storage/delete-kb-documents", () => ({
  cleanupDeletedKbDocuments: cleanupDocsMock,
}));

const getPresignedUrlMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue("https://s3.example.com/presigned"),
);
vi.mock("@/lib/storage/get-presigned-url", () => ({
  getPresignedUrl: getPresignedUrlMock,
}));

import { cleanupStorage } from "@/actions/settings/cleanup-storage";
import { deleteStorageItems } from "@/actions/settings/delete-storage-items";
import { getStorageItemUrl } from "@/actions/settings/get-storage-item-url";
import { getStorageSummary } from "@/actions/settings/get-storage-summary";
import { listStorageItems } from "@/actions/settings/list-storage-items";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";

describe("storage server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00.000Z"));
    dbSelectQueue.queue = [];
    dbDeleteQueue.queue = [];
    requireSessionMock.mockResolvedValue({
      user: { id: "user-1", email: "test@example.com" },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("getStorageSummary returns unauthorized when session is missing", async () => {
    requireSessionMock.mockRejectedValueOnce(
      new AppException({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      }),
    );

    const res = await getStorageSummary();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.UNAUTHORIZED);
  });

  it("getStorageSummary aggregates sources, categories, deduped bytes, top KBs, and cleanup counts", async () => {
    const staleDate = new Date("2026-12-22T00:00:00.000Z");
    const freshDate = new Date("2026-12-24T11:00:00.000Z");
    dbSelectQueue.queue = [
      [
        {
          name: "photo.png",
          mimeType: "image/png",
          size: 1000,
          messageId: "m-1",
          workflowRunId: null,
          createdAt: freshDate,
        },
        {
          name: "photo-clone.png",
          mimeType: "image/png",
          size: 1000,
          messageId: "m-2",
          workflowRunId: null,
          createdAt: freshDate,
        },
        {
          name: "input.csv",
          mimeType: "text/csv",
          size: 500,
          messageId: null,
          workflowRunId: "wr-1",
          createdAt: freshDate,
        },
        {
          name: "abandoned.pdf",
          mimeType: "application/pdf",
          size: 2000,
          messageId: null,
          workflowRunId: null,
          createdAt: staleDate,
        },
        {
          name: "active-stage.txt",
          mimeType: "text/plain",
          size: 300,
          messageId: null,
          workflowRunId: null,
          createdAt: freshDate,
        },
      ],
      [
        {
          kbId: "kb-1",
          kbName: "Docs KB",
          name: "guide.pdf",
          mimeType: "application/pdf",
          size: 4000,
          status: "ready",
        },
        {
          kbId: "kb-1",
          kbName: "Docs KB",
          name: "guide-part2.pdf",
          mimeType: "application/pdf",
          size: 500,
          status: "ready",
        },
        {
          kbId: "kb-2",
          kbName: "Broken KB",
          name: "bad.pdf",
          mimeType: "application/pdf",
          size: 600,
          status: "failed",
        },
        {
          kbId: "kb-3",
          kbName: "Tie KB",
          name: "tie-1.pdf",
          mimeType: "application/pdf",
          size: 300,
          status: "ready",
        },
        {
          kbId: "kb-3",
          kbName: "Tie KB",
          name: "tie-2.pdf",
          mimeType: "application/pdf",
          size: 300,
          status: "ready",
        },
        {
          kbId: "kb-4",
          kbName: "Null Size KB",
          name: "null.pdf",
          mimeType: "application/pdf",
          size: null,
          status: "ready",
        },
        {
          kbId: "kb-4",
          kbName: "Null Size KB",
          name: "nan.pdf",
          mimeType: "application/pdf",
          size: Number.NaN,
          status: "ready",
        },
      ],
    ];

    const res = await getStorageSummary();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.totalBytes).toBe(10500);
    expect(res.value.uniqueBytes).toBe(9500);
    expect(res.value.quota.usedBytes).toBe(9500);
    expect(dbMock.select).toHaveBeenCalledTimes(2);
    expect(dbMock.execute).toHaveBeenCalledTimes(1);
    expect(res.value.totalFiles).toBe(12);
    expect(res.value.bySource.chat).toEqual({ count: 2, bytes: 2000 });
    expect(res.value.bySource.workflow).toEqual({ count: 1, bytes: 500 });
    expect(res.value.bySource.unlinked).toEqual({ count: 2, bytes: 2300 });
    expect(res.value.bySource.kb).toEqual({ count: 7, bytes: 5700 });
    expect(res.value.byCategory.image).toEqual({ count: 2, bytes: 2000 });
    expect(res.value.byCategory.pdf).toEqual({ count: 8, bytes: 7700 });
    expect(res.value.cleanup).toEqual({
      staleUnlinkedCount: 1,
      staleUnlinkedBytes: 2000,
      failedKbDocCount: 1,
      failedKbDocBytes: 600,
    });
    expect(res.value.topKnowledgebases[0]?.id).toBe("kb-1");
  });

  it("listStorageItems filters, sorts, and paginates combined rows", async () => {
    dbSelectQueue.queue = [
      [
        {
          id: "a-1",
          name: "alpha.png",
          mimeType: "image/png",
          size: 100,
          messageId: "m-1",
          workflowRunId: null,
          createdAt: new Date("2026-12-20T00:00:00.000Z"),
          chatId: "c-1",
          chatTitle: "Design Chat",
        },
      ],
      [
        {
          id: "d-1",
          name: "beta.pdf",
          mimeType: "application/pdf",
          size: 500,
          status: "ready",
          createdAt: new Date("2026-12-23T00:00:00.000Z"),
          kbId: "kb-1",
          kbName: "Main KB",
        },
      ],
    ];

    const res = await listStorageItems({ sort: "size_desc", page: 1, pageSize: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.total).toBe(2);
    expect(res.value.items).toHaveLength(1);
    expect(res.value.items[0]?.id).toBe("d-1");
    expect(res.value.items[0]?.parentName).toBe("Main KB");
  });

  it("deleteStorageItems sweeps orphan attachment keys and cleans KB docs", async () => {
    dbDeleteQueue.queue = [
      [{ id: "a-1", key: "att/key-1", size: 250 }],
      [
        {
          id: "d-1",
          kbId: "kb-1",
          s3Key: "kb/key-1.pdf",
          mimeType: "application/pdf",
          status: "ready",
          size: 1000,
        },
      ],
    ];

    const res = await deleteStorageItems({
      items: [
        { id: "a-1", kind: "attachment" },
        { id: "d-1", kind: "kb_document" },
      ],
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ deletedCount: 2, freedBytes: 1250 });
    expect(sweepMock).toHaveBeenCalledWith(["att/key-1"]);
    expect(cleanupDocsMock).toHaveBeenCalledTimes(1);
  });

  it("cleanupStorage handles stale_unlinked and failed_kb_docs", async () => {
    dbDeleteQueue.queue = [[{ key: "old-1", size: 400 }]];
    const staleRes = await cleanupStorage({ target: "stale_unlinked" });
    expect(staleRes.ok).toBe(true);
    if (staleRes.ok) {
      expect(staleRes.value).toEqual({ deletedCount: 1, freedBytes: 400 });
    }
    expect(sweepMock).toHaveBeenCalledWith(["old-1"]);

    dbDeleteQueue.queue = [
      [
        {
          id: "d-fail",
          kbId: "kb-1",
          s3Key: "kb/fail.pdf",
          mimeType: "application/pdf",
          status: "failed",
          size: 900,
        },
      ],
    ];
    const failedRes = await cleanupStorage({ target: "failed_kb_docs" });
    expect(failedRes.ok).toBe(true);
    if (failedRes.ok) {
      expect(failedRes.value).toEqual({ deletedCount: 1, freedBytes: 900 });
    }
    expect(cleanupDocsMock).toHaveBeenCalledTimes(1);
  });

  it("getStorageItemUrl returns NOT_FOUND when missing and presigned URL when owned", async () => {
    dbSelectQueue.queue = [[]];
    const missingRes = await getStorageItemUrl({
      id: "missing",
      kind: "attachment",
    });
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) expect(missingRes.error.code).toBe(ERROR_CODE.NOT_FOUND);

    dbSelectQueue.queue = [[{ name: "spec.pdf", s3Key: "kb/spec.pdf" }]];
    const okRes = await getStorageItemUrl({
      id: "doc-1",
      kind: "kb_document",
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value).toEqual({
        url: "https://s3.example.com/presigned",
        name: "spec.pdf",
      });
    }

    dbSelectQueue.queue = [[{ name: "photo.png", key: "att/photo.png" }]];
    const attOkRes = await getStorageItemUrl({
      id: "att-1",
      kind: "attachment",
    });
    expect(attOkRes.ok).toBe(true);
    if (attOkRes.ok) {
      expect(attOkRes.value).toEqual({
        url: "https://s3.example.com/presigned",
        name: "photo.png",
      });
    }

    dbSelectQueue.queue = [[]];
    const kbMissingRes = await getStorageItemUrl({
      id: "missing-kb",
      kind: "kb_document",
    });
    expect(kbMissingRes.ok).toBe(false);
    if (!kbMissingRes.ok) {
      expect(kbMissingRes.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });

  it("listStorageItems supports search, source, category filters and all sort modes", async () => {
    const baseAtt = [
      {
        id: "a-1",
        name: "alpha.png",
        mimeType: "image/png",
        size: 100,
        messageId: "m-1",
        workflowRunId: null,
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        chatId: "c-1",
        chatTitle: "Design Chat",
      },
      {
        id: "a-orphan-chat",
        name: "orphan-chat.png",
        mimeType: "image/png",
        size: 100,
        messageId: "m-missing",
        workflowRunId: null,
        createdAt: new Date("2026-12-20T01:00:00.000Z"),
        chatId: null,
        chatTitle: null,
      },
      {
        id: "a-2",
        name: "zebra.csv",
        mimeType: "text/csv",
        size: 200,
        messageId: null,
        workflowRunId: "wr-1",
        createdAt: new Date("2026-12-22T00:00:00.000Z"),
        chatId: null,
        chatTitle: null,
      },
      {
        id: "a-3",
        name: "stale.pdf",
        mimeType: "application/pdf",
        size: null,
        messageId: null,
        workflowRunId: null,
        createdAt: new Date("2026-12-10T00:00:00.000Z"),
        chatId: null,
        chatTitle: null,
      },
    ];
    const baseDocs = [
      {
        id: "d-1",
        name: "beta.pdf",
        mimeType: "application/pdf",
        size: 500,
        status: "ready",
        createdAt: new Date("2026-12-23T00:00:00.000Z"),
        kbId: "kb-1",
        kbName: "Main KB",
      },
      {
        id: "d-2",
        name: "gamma.txt",
        mimeType: "text/plain",
        size: null,
        status: "failed",
        createdAt: new Date("2026-12-21T00:00:00.000Z"),
        kbId: "kb-1",
        kbName: "Main KB",
      },
    ];

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const newestRes = await listStorageItems({ sort: "newest" });
    expect(newestRes.ok).toBe(true);
    if (newestRes.ok) {
      expect(newestRes.value.items.map((i) => i.id)).toEqual([
        "d-1",
        "a-2",
        "d-2",
        "a-orphan-chat",
        "a-1",
        "a-3",
      ]);
      expect(newestRes.value.items[5]?.isStale).toBe(true);
    }

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const oldestRes = await listStorageItems({ sort: "oldest" });
    expect(oldestRes.ok).toBe(true);
    if (oldestRes.ok) {
      expect(oldestRes.value.items[0]?.id).toBe("a-3");
    }

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const nameRes = await listStorageItems({ sort: "name_asc" });
    expect(nameRes.ok).toBe(true);
    if (nameRes.ok) {
      expect(nameRes.value.items.map((i) => i.name)).toEqual([
        "alpha.png",
        "beta.pdf",
        "gamma.txt",
        "orphan-chat.png",
        "stale.pdf",
        "zebra.csv",
      ]);
    }

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const sizeTieRes = await listStorageItems({ sort: "size_desc" });
    expect(sizeTieRes.ok).toBe(true);

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const filteredRes = await listStorageItems({
      source: "workflow",
      category: "spreadsheet",
      search: "zeb",
    });
    expect(filteredRes.ok).toBe(true);
    if (filteredRes.ok) {
      expect(filteredRes.value.items.map((i) => i.id)).toEqual(["a-2"]);
    }

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const catFilterRes = await listStorageItems({
      source: "chat",
      category: "pdf",
    });
    expect(catFilterRes.ok).toBe(true);
    if (catFilterRes.ok) expect(catFilterRes.value.items).toEqual([]);

    dbSelectQueue.queue = [baseAtt, baseDocs];
    const searchAttMissRes = await listStorageItems({ search: "beta" });
    expect(searchAttMissRes.ok).toBe(true);
    if (searchAttMissRes.ok) {
      expect(searchAttMissRes.value.items.map((i) => i.id)).toEqual(["d-1"]);
    }

    dbSelectQueue.queue = [baseDocs];
    const kbOnlyRes = await listStorageItems({
      source: "kb",
      category: "pdf",
      search: "beta",
    });
    expect(kbOnlyRes.ok).toBe(true);
    if (kbOnlyRes.ok) {
      expect(kbOnlyRes.value.items.map((i) => i.id)).toEqual(["d-1"]);
    }

    dbSelectQueue.queue = [baseDocs];
    const kbMissRes = await listStorageItems({ source: "kb", search: "nope" });
    expect(kbMissRes.ok).toBe(true);
    if (kbMissRes.ok) expect(kbMissRes.value.items).toEqual([]);

    dbSelectQueue.queue = [baseDocs];
    const kbCatMissRes = await listStorageItems({
      source: "kb",
      category: "image",
    });
    expect(kbCatMissRes.ok).toBe(true);
    if (kbCatMissRes.ok) expect(kbCatMissRes.value.items).toEqual([]);
  });

  it("deleteStorageItems deduplicates IDs and skips cleanup when 0 rows deleted", async () => {
    dbDeleteQueue.queue = [[], []];
    const res = await deleteStorageItems({
      items: [
        { id: "a-1", kind: "attachment" },
        { id: "a-1", kind: "attachment" },
        { id: "d-1", kind: "kb_document" },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual({ deletedCount: 0, freedBytes: 0 });
    expect(sweepMock).not.toHaveBeenCalled();
    expect(cleanupDocsMock).not.toHaveBeenCalled();

    dbDeleteQueue.queue = [[{ id: "a-2", key: "att/a-2", size: 10 }]];
    const attOnlyRes = await deleteStorageItems({
      items: [{ id: "a-2", kind: "attachment" }],
    });
    expect(attOnlyRes.ok).toBe(true);
    expect(sweepMock).toHaveBeenCalledWith(["att/a-2"]);

    dbDeleteQueue.queue = [
      [
        {
          id: "d-2",
          kbId: "kb-1",
          s3Key: "kb/d-2",
          mimeType: "text/plain",
          status: "ready",
          size: 20,
        },
      ],
    ];
    const kbOnlyRes = await deleteStorageItems({
      items: [{ id: "d-2", kind: "kb_document" }],
    });
    expect(kbOnlyRes.ok).toBe(true);
    expect(cleanupDocsMock).toHaveBeenCalledTimes(1);
  });

  it("cleanupStorage skips downstream cleanup when 0 rows deleted", async () => {
    dbDeleteQueue.queue = [[]];
    const staleRes = await cleanupStorage({ target: "stale_unlinked" });
    expect(staleRes.ok).toBe(true);
    if (staleRes.ok) expect(staleRes.value).toEqual({ deletedCount: 0, freedBytes: 0 });
    expect(sweepMock).not.toHaveBeenCalled();

    dbDeleteQueue.queue = [[]];
    const failedRes = await cleanupStorage({ target: "failed_kb_docs" });
    expect(failedRes.ok).toBe(true);
    if (failedRes.ok) expect(failedRes.value).toEqual({ deletedCount: 0, freedBytes: 0 });
    expect(cleanupDocsMock).not.toHaveBeenCalled();
  });
});
