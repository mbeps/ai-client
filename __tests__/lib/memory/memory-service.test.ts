import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelect,
  mockInsert,
  mockUpdate,
  mockDelete,
  mockExecute,
  mockTransaction,
  mockGetUserSettingsByUserId,
} = vi.hoisted(() => {
  const mockSelect = vi.fn();
  const mockInsert = vi.fn();
  const mockUpdate = vi.fn();
  const mockDelete = vi.fn();
  const mockExecute = vi.fn().mockResolvedValue([]);
  const mockDbObj = {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    execute: mockExecute,
  };
  const mockTransaction = vi.fn(
    async (fn: (tx: typeof mockDbObj) => Promise<unknown>) => fn(mockDbObj),
  );
  return {
    mockSelect,
    mockInsert,
    mockUpdate,
    mockDelete,
    mockExecute,
    mockTransaction,
    mockGetUserSettingsByUserId: vi.fn(),
  };
});

vi.mock("@/lib/user/get-user-settings-by-id", () => ({
  getUserSettingsByUserId: (userId: string) =>
    mockGetUserSettingsByUserId(userId),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    execute: mockExecute,
    transaction: mockTransaction,
  },
}));

import { deleteMemoriesForUser } from "@/lib/memory/delete-memories-for-user";
import { isMemoryEnabledForUser } from "@/lib/memory/is-memory-enabled-for-user";
import { retrieveRelevantMemories } from "@/lib/memory/retrieve-relevant-memories";
import { saveMemoryForUser } from "@/lib/memory/save-memory-for-user";
import { updateMemoryForUser } from "@/lib/memory/update-memory-for-user";

describe("memory-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserSettingsByUserId.mockResolvedValue(null);
    mockExecute.mockResolvedValue([]);
  });

  describe("saveMemoryForUser", () => {
    it("returns FORBIDDEN error when memoryEnabled is false in user settings", async () => {
      mockGetUserSettingsByUserId.mockResolvedValue({
        id: "settings-1",
        userId: "user-1",
        memoryEnabled: false,
      });

      const res = await saveMemoryForUser("user-1", "Prefers TypeScript");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "FORBIDDEN",
          message: "Memory is disabled for this user",
        }),
      });
      expect(mockSelect).not.toHaveBeenCalled();
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it("fails closed with FORBIDDEN if getUserSettingsByUserId rejects", async () => {
      mockGetUserSettingsByUserId.mockRejectedValueOnce(
        new Error("Settings unavailable"),
      );

      const result = await saveMemoryForUser("user-1", "Should not save");
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "FORBIDDEN",
          message: "Memory is disabled for this user",
        }),
      });
      expect(mockSelect).not.toHaveBeenCalled();
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it("inserts into postgres when no duplicate memory exists", async () => {
      const now = new Date();
      const mockInserted = {
        id: "mem-1",
        userId: "user-1",
        content: "Prefers TypeScript",
        createdAt: now,
        updatedAt: now,
      };

      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        });

      const onConflictDoNothing = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([mockInserted]),
      });
      mockInsert.mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing,
          returning: vi.fn().mockResolvedValue([mockInserted]),
        }),
      });

      const result = await saveMemoryForUser("user-1", "  Prefers TypeScript  ");

      expect(result).toEqual({
        ok: true,
        value: {
          id: "mem-1",
          userId: "user-1",
          content: "Prefers TypeScript",
          createdAt: now,
          updatedAt: now,
          deduplicated: false,
        },
      });
      expect(mockTransaction).toHaveBeenCalledOnce();
      expect(mockExecute).toHaveBeenCalledOnce();
      const saveLockQuery = new PgDialect().sqlToQuery(
        mockExecute.mock.calls[0][0] as SQL,
      );
      expect(saveLockQuery.sql).toBe(
        "SELECT pg_advisory_xact_lock(hashtext('user_memory:' || $1))",
      );
      expect(saveLockQuery.params).toEqual(["user-1"]);
      expect(onConflictDoNothing).toHaveBeenCalledOnce();
    });

    it("rejects new memory with INVALID_INPUT when 500-row cap is reached (DB-17)", async () => {
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 500 }]),
          }),
        });

      const res = await saveMemoryForUser("user-1", "501st memory");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it("falls back to 0 when count query returns no row", async () => {
      const now = new Date();
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        });
      mockInsert.mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: "mem-fallback",
                userId: "user-1",
                content: "Fallback count",
                createdAt: now,
                updatedAt: now,
              },
            ]),
          }),
        }),
      });

      const res = await saveMemoryForUser("user-1", "Fallback count");
      expect(res.ok).toBe(true);
    });

    it("deduplicates case-insensitive duplicate and updates updatedAt timestamp", async () => {
      const createdAt = new Date("2026-01-01T00:00:00Z");
      const oldUpdatedAt = new Date("2026-01-01T00:00:00Z");
      const newUpdatedAt = new Date("2026-01-02T12:00:00Z");

      const existingRecord = {
        id: "mem-existing",
        userId: "user-1",
        content: "Prefers TypeScript",
        createdAt,
        updatedAt: oldUpdatedAt,
      };

      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([existingRecord]),
          }),
        }),
      });

      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              { ...existingRecord, updatedAt: newUpdatedAt },
            ]),
          }),
        }),
      });

      const result = await saveMemoryForUser("user-1", "prefers typescript");

      expect(result).toEqual({
        ok: true,
        value: {
          id: "mem-existing",
          userId: "user-1",
          content: "Prefers TypeScript",
          createdAt,
          updatedAt: newUpdatedAt,
          deduplicated: true,
        },
      });
      expect(mockInsert).not.toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalled();
    });

    it("falls back to existing.updatedAt if update returning yields no row", async () => {
      const createdAt = new Date("2026-01-01T00:00:00Z");
      const oldUpdatedAt = new Date("2026-01-01T00:00:00Z");

      const existingRecord = {
        id: "mem-existing-2",
        userId: "user-1",
        content: "Uses PostgreSQL",
        createdAt,
        updatedAt: oldUpdatedAt,
      };

      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([existingRecord]),
          }),
        }),
      });

      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await saveMemoryForUser("user-1", "Uses PostgreSQL");

      expect(result).toEqual({
        ok: true,
        value: {
          id: "mem-existing-2",
          userId: "user-1",
          content: "Uses PostgreSQL",
          createdAt,
          updatedAt: oldUpdatedAt,
          deduplicated: true,
        },
      });
    });

    it("re-queries conflicting row and returns deduplicated: true when onConflictDoNothing returns no row (DB-16)", async () => {
      const createdAt = new Date("2026-01-01T00:00:00Z");
      const updatedAt = new Date("2026-01-02T00:00:00Z");
      const conflictingRow = {
        id: "mem-conflict",
        userId: "user-1",
        content: "Prefers Rust",
        createdAt,
        updatedAt,
      };

      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([conflictingRow]),
            }),
          }),
        });

      mockInsert.mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await saveMemoryForUser("user-1", "Prefers Rust");

      expect(result).toEqual({
        ok: true,
        value: {
          id: "mem-conflict",
          userId: "user-1",
          content: "Prefers Rust",
          createdAt,
          updatedAt,
          deduplicated: true,
        },
      });
    });

    it("returns CONFLICT if onConflictDoNothing returns no row and conflicting row is gone", async () => {
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      mockInsert.mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await saveMemoryForUser("user-1", "Vanished memory");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CONFLICT");
      }
    });
  });

  describe("updateMemoryForUser", () => {
    it("updates postgres inside a transaction with advisory lock and returns updated memory", async () => {
      const mockUpdated = {
        id: "mem-1",
        userId: "user-1",
        content: "Updated preference",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockUpdated]),
          }),
        }),
      });

      const result = await updateMemoryForUser(
        "user-1",
        "mem-1",
        "Updated preference",
      );

      expect(result).toEqual({ ok: true, value: mockUpdated });
      expect(mockTransaction).toHaveBeenCalledOnce();
      expect(mockExecute).toHaveBeenCalledOnce();
      const updateLockQuery = new PgDialect().sqlToQuery(
        mockExecute.mock.calls[0][0] as SQL,
      );
      expect(updateLockQuery.sql).toBe(
        "SELECT pg_advisory_xact_lock(hashtext('user_memory:' || $1))",
      );
      expect(updateLockQuery.params).toEqual(["user-1"]);
      expect(mockUpdate).toHaveBeenCalled();
    });

    it("returns CONFLICT when updating to a case-insensitive duplicate memory (RM-13)", async () => {
      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: "mem-other" }]),
          }),
        }),
      });

      const res = await updateMemoryForUser(
        "user-1",
        "mem-1",
        "  prefers typescript ",
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("CONFLICT");
      }
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("returns CONFLICT when unique index 23505 triggers during updateMemoryForUser (RM-13)", async () => {
      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockRejectedValueOnce({ code: "23505" }),
          }),
        }),
      });

      const res = await updateMemoryForUser("user-1", "mem-1", "Duplicate");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("CONFLICT");
      }
    });

    it("rethrows unexpected errors during updateMemoryForUser", async () => {
      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi
              .fn()
              .mockRejectedValueOnce(new Error("Connection reset")),
          }),
        }),
      });

      await expect(
        updateMemoryForUser("user-1", "mem-1", "Any content"),
      ).rejects.toThrow("Connection reset");
    });

    it("returns NOT_FOUND error when memory to update is not found", async () => {
      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      mockUpdate.mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const res = await updateMemoryForUser("user-1", "mem-missing", "Content");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "NOT_FOUND",
          message: "Memory not found",
        }),
      });
    });
  });

  describe("deleteMemoriesForUser", () => {
    it("deletes multiple memories from postgres", async () => {
      mockDelete.mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      await deleteMemoriesForUser("user-1", ["mem-1", "mem-2"]);

      expect(mockDelete).toHaveBeenCalled();
    });

    it("returns early if ids array is empty", async () => {
      await deleteMemoriesForUser("user-1", []);

      expect(mockDelete).not.toHaveBeenCalled();
    });
  });

  describe("isMemoryEnabledForUser", () => {
    it("returns true when user settings row is null", async () => {
      mockGetUserSettingsByUserId.mockResolvedValueOnce(null);
      await expect(isMemoryEnabledForUser("user-1")).resolves.toBe(true);
    });

    it("returns true when memoryEnabled is true", async () => {
      mockGetUserSettingsByUserId.mockResolvedValueOnce({
        id: "settings-1",
        userId: "user-1",
        memoryEnabled: true,
      });
      await expect(isMemoryEnabledForUser("user-1")).resolves.toBe(true);
    });

    it("returns false when memoryEnabled is false", async () => {
      mockGetUserSettingsByUserId.mockResolvedValueOnce({
        id: "settings-1",
        userId: "user-1",
        memoryEnabled: false,
      });
      await expect(isMemoryEnabledForUser("user-1")).resolves.toBe(false);
    });

    it("fails closed returning false when getUserSettingsByUserId rejects", async () => {
      mockGetUserSettingsByUserId.mockRejectedValueOnce(new Error("DB error"));
      await expect(isMemoryEnabledForUser("user-1")).resolves.toBe(false);
    });
  });

  describe("retrieveRelevantMemories", () => {
    it("returns empty array immediately without querying when memoryEnabled is false", async () => {
      mockGetUserSettingsByUserId.mockResolvedValue({
        id: "settings-1",
        userId: "user-1",
        memoryEnabled: false,
      });

      const memories = await retrieveRelevantMemories("user-1");
      expect(memories).toEqual([]);
      expect(mockSelect).not.toHaveBeenCalled();
    });

    it("fails closed with empty array if getUserSettingsByUserId rejects", async () => {
      mockGetUserSettingsByUserId.mockRejectedValueOnce(
        new Error("Settings failed"),
      );

      const memories = await retrieveRelevantMemories("user-1");
      expect(memories).toEqual([]);
      expect(mockSelect).not.toHaveBeenCalled();
    });

    it("returns empty array when user has 0 memories in database", async () => {
      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const memories = await retrieveRelevantMemories("user-1");
      expect(memories).toEqual([]);
    });

    it("returns memories ordered by updatedAt with limit from PostgreSQL", async () => {
      const rows = [{ content: "Memory 1" }, { content: "Memory 2" }];

      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(rows),
            }),
          }),
        }),
      });

      const memories = await retrieveRelevantMemories("user-1", { limit: 10 });

      expect(memories).toEqual(["Memory 1", "Memory 2"]);
      expect(mockSelect).toHaveBeenCalled();
    });

    it("uses default limit of 20 when options parameter is omitted", async () => {
      const mockLimitFn = vi
        .fn()
        .mockResolvedValue([{ content: "Default limit memory" }]);

      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: mockLimitFn,
            }),
          }),
        }),
      });

      const memories = await retrieveRelevantMemories("user-1");

      expect(memories).toEqual(["Default limit memory"]);
      expect(mockLimitFn).toHaveBeenCalledWith(20);
    });

    it("skips getUserSettingsByUserId when memoryEnabled boolean is pre-supplied", async () => {
      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ content: "Fast memory" }]),
            }),
          }),
        }),
      });

      const enabledMemories = await retrieveRelevantMemories("user-1", {
        memoryEnabled: true,
      });
      expect(enabledMemories).toEqual(["Fast memory"]);
      expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();

      const disabledMemories = await retrieveRelevantMemories("user-1", {
        memoryEnabled: false,
      });
      expect(disabledMemories).toEqual([]);
      expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();
    });

    it("supports Promise<boolean> for memoryEnabled and fails closed on rejection", async () => {
      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ content: "Async memory" }]),
            }),
          }),
        }),
      });

      await expect(
        retrieveRelevantMemories("user-1", {
          memoryEnabled: Promise.resolve(true),
        }),
      ).resolves.toEqual(["Async memory"]);
      expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();

      await expect(
        retrieveRelevantMemories("user-1", {
          memoryEnabled: Promise.resolve(false),
        }),
      ).resolves.toEqual([]);

      await expect(
        retrieveRelevantMemories("user-1", {
          memoryEnabled: Promise.reject(new Error("boom")),
        }),
      ).resolves.toEqual([]);
      expect(mockGetUserSettingsByUserId).not.toHaveBeenCalled();
    });
  });
});
