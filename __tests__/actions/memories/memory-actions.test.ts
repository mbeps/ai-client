import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireSession,
  mockSaveMemoryForUser,
  mockUpdateMemoryForUser,
  mockDeleteMemoryForUser,
  mockSelect,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockSaveMemoryForUser: vi.fn(),
  mockUpdateMemoryForUser: vi.fn(),
  mockDeleteMemoryForUser: vi.fn(),
  mockSelect: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: () => mockRequireSession(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/lib/memory/save-memory-for-user", () => ({
  saveMemoryForUser: (...args: any[]) => mockSaveMemoryForUser(...args),
}));

vi.mock("@/lib/memory/update-memory-for-user", () => ({
  updateMemoryForUser: (...args: any[]) => mockUpdateMemoryForUser(...args),
}));

vi.mock("@/lib/memory/delete-memories-for-user", () => ({
  deleteMemoriesForUser: (...args: any[]) => mockDeleteMemoryForUser(...args),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
  },
}));

import { createMemory } from "@/actions/memories/create-memory";
import { deleteMemories } from "@/actions/memories/delete-memories";
import { listMemories } from "@/actions/memories/list-memories";
import { updateMemory } from "@/actions/memories/update-memory";

describe("Memory Server Actions", () => {
  const testSession = { user: { id: "user-123" } };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue(testSession);
  });

  describe("listMemories", () => {
    it("fetches memories for the authenticated user including projectId", async () => {
      const now = new Date();
      const mockRows = [
        {
          id: "m-1",
          userId: "user-123",
          projectId: null,
          content: "Prefers TypeScript",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "m-2",
          userId: "user-123",
          projectId: "proj-1",
          content: "Uses Drizzle ORM",
          createdAt: now,
          updatedAt: now,
        },
      ];

      mockSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue(mockRows),
          }),
        }),
      });

      const result = await listMemories();
      expect(result).toEqual({ ok: true, value: mockRows });
      expect(mockRequireSession).toHaveBeenCalled();
    });
  });

  describe("createMemory", () => {
    it("validates input and saves global memory for session user", async () => {
      const mockResult = {
        id: "m-1",
        userId: "user-123",
        projectId: null,
        content: "Prefers concise replies",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockSaveMemoryForUser.mockResolvedValue({ ok: true, value: mockResult });

      const result = await createMemory({ content: "Prefers concise replies" });
      expect(result).toEqual({ ok: true, value: mockResult });
      expect(mockSaveMemoryForUser).toHaveBeenCalledWith(
        "user-123",
        "Prefers concise replies",
        null,
      );
    });

    it("forwards projectId when creating a project-scoped memory", async () => {
      const projectId = crypto.randomUUID();
      const mockResult = {
        id: "m-2",
        userId: "user-123",
        projectId,
        content: "Uses Postgres 17",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockSaveMemoryForUser.mockResolvedValue({ ok: true, value: mockResult });

      const result = await createMemory({
        content: "Uses Postgres 17",
        projectId,
      });
      expect(result).toEqual({ ok: true, value: mockResult });
      expect(mockSaveMemoryForUser).toHaveBeenCalledWith(
        "user-123",
        "Uses Postgres 17",
        projectId,
      );
    });

    it("rejects invalid input", async () => {
      const res = await createMemory({ content: "" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });
  });

  describe("updateMemory", () => {
    it("validates input and updates memory for session user", async () => {
      const id = crypto.randomUUID();
      const mockResult = {
        id,
        userId: "user-123",
        content: "Updated preference",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockUpdateMemoryForUser.mockResolvedValue({
        ok: true,
        value: mockResult,
      });

      const result = await updateMemory({ id, content: "Updated preference" });
      expect(result).toEqual({ ok: true, value: mockResult });
      expect(mockUpdateMemoryForUser).toHaveBeenCalledWith(
        "user-123",
        id,
        "Updated preference",
      );
    });

    it("rejects invalid input", async () => {
      const res = await updateMemory({ id: "invalid-uuid", content: "" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });
  });

  describe("deleteMemories", () => {
    it("validates array of IDs and deletes memories for session user", async () => {
      const id1 = crypto.randomUUID();
      const id2 = crypto.randomUUID();
      mockDeleteMemoryForUser.mockResolvedValue(undefined);

      const res = await deleteMemories({ ids: [id1, id2] });
      expect(res).toEqual({ ok: true, value: undefined });
      expect(mockDeleteMemoryForUser).toHaveBeenCalledWith("user-123", [
        id1,
        id2,
      ]);
    });

    it("supports single memory ID in array", async () => {
      const id = crypto.randomUUID();
      mockDeleteMemoryForUser.mockResolvedValue(undefined);

      const res = await deleteMemories({ ids: [id] });
      expect(res).toEqual({ ok: true, value: undefined });
      expect(mockDeleteMemoryForUser).toHaveBeenCalledWith("user-123", [id]);
    });

    it("rejects invalid input", async () => {
      const res = await deleteMemories({ ids: ["invalid-uuid"] });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it("accepts 500 UUIDs without calling revalidatePath", async () => {
      const ids = Array.from({ length: 500 }, () => crypto.randomUUID());
      mockDeleteMemoryForUser.mockResolvedValue(undefined);

      const res = await deleteMemories({ ids });
      expect(res).toEqual({ ok: true, value: undefined });
      expect(mockDeleteMemoryForUser).toHaveBeenCalledWith("user-123", ids);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    });

    it("rejects 501 UUIDs with INVALID_INPUT", async () => {
      const ids = Array.from({ length: 501 }, () => crypto.randomUUID());
      const res = await deleteMemories({ ids });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
      expect(mockDeleteMemoryForUser).not.toHaveBeenCalled();
    });
  });
});

