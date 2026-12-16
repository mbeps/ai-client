import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c: any = {};
  c.select = vi.fn().mockReturnValue(c);
  c.from = vi.fn().mockReturnValue(c);
  c.where = vi.fn().mockReturnValue(c);
  c.orderBy = vi.fn().mockReturnValue(c);
  c.limit = vi.fn().mockReturnValue(c);
  c.offset = vi.fn().mockReturnValue(c);
  c.update = vi.fn().mockReturnValue(c);
  c.set = vi.fn().mockReturnValue(c);
  c.delete = vi.fn().mockReturnValue(c);
  c.returning = vi.fn().mockReturnValue(c);
  c.$dynamic = vi.fn().mockReturnValue(c);
  c.transaction = vi.fn(async (cb: any) => cb(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockRequireSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

import { deleteResourceWithUnbind } from "@/lib/db/delete-resource-with-unbind";

describe("lib/db helpers", () => {
  const mockTable = {
    id: "id_col",
    userId: "user_id_col",
    updatedAt: "updated_at_col",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.orderBy.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.offset.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.$dynamic.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(async (cb: any) => cb(chainable));

    mockRequireSession.mockResolvedValue({
      user: { id: "user-123" },
    });
  });

  describe("deleteResourceWithUnbind", () => {
    it("unbinds from table with userId and deletes resource", async () => {
      const unbindTable = {
        userId: "user_col",
        projectId: "project_id_col",
      };
      chainable.where.mockResolvedValueOnce([{ id: "res-1" }]);
      chainable.returning.mockResolvedValueOnce([{ id: "res-1" }]);

      const result = await deleteResourceWithUnbind(
        mockTable,
        "res-1",
        "user-123",
        { table: unbindTable, field: "projectId" },
      );

      expect(result).toEqual([{ id: "res-1" }]);
      expect(chainable.update).toHaveBeenCalledWith(unbindTable);
      expect(chainable.set).toHaveBeenCalledWith({ projectId: null });
      expect(chainable.delete).toHaveBeenCalledWith(mockTable);
    });

    it("unbinds from table without userId and handles array of IDs", async () => {
      const unbindTable = {
        projectId: "project_id_col",
      };
      chainable.where.mockResolvedValueOnce([{ id: "res-1" }, { id: "res-2" }]);
      chainable.returning.mockResolvedValueOnce([{ id: "res-1" }, { id: "res-2" }]);

      const result = await deleteResourceWithUnbind(
        mockTable,
        ["res-1", "res-2"],
        "user-123",
        { table: unbindTable, field: "projectId" },
      );

      expect(result).toHaveLength(2);
    });

    it("returns empty array without unbinding when no owned records exist", async () => {
      const unbindTable = { projectId: "project_id_col" };
      chainable.where.mockResolvedValueOnce([]);

      const result = await deleteResourceWithUnbind(
        mockTable,
        "missing-1",
        "user-123",
        { table: unbindTable, field: "projectId" },
      );

      expect(result).toEqual([]);
      expect(chainable.update).not.toHaveBeenCalled();
      expect(chainable.delete).not.toHaveBeenCalled();
    });

    it("invokes onBeforeDelete callback with tx and ownedIds", async () => {
      const unbindTable = { projectId: "project_id_col" };
      const onBeforeDelete = vi.fn().mockResolvedValue(undefined);
      chainable.where.mockResolvedValueOnce([{ id: "res-1" }]);
      chainable.returning.mockResolvedValueOnce([{ id: "res-1" }]);

      const result = await deleteResourceWithUnbind(
        mockTable,
        "res-1",
        "user-123",
        { table: unbindTable, field: "projectId" },
        onBeforeDelete,
      );

      expect(result).toEqual([{ id: "res-1" }]);
      expect(onBeforeDelete).toHaveBeenCalledWith(chainable, ["res-1"]);
    });
  });
});

