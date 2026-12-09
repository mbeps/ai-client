import { beforeEach, describe, expect, it, vi } from "vitest";
import { listScratchpadFiles } from "@/lib/subagents/list-scratchpad-files";
import { normaliseScratchpadPath } from "@/lib/subagents/normalise-scratchpad-path";
import { readScratchpadFile } from "@/lib/subagents/read-scratchpad-file";
import { upsertScratchpadFile } from "@/lib/subagents/scratchpad-service";

const mockDb = vi.hoisted(() => {
  return {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
  };
});

vi.mock("@/drizzle/db", () => ({
  db: mockDb,
}));

describe("scratchpad-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("normaliseScratchpadPath", () => {
    it("strips leading slashes and prevents directory traversal", () => {
      expect(normaliseScratchpadPath("/notes/doc.md")).toBe("notes/doc.md");
      expect(normaliseScratchpadPath("../../secret.env")).toBe("secret.env");
      expect(normaliseScratchpadPath("a/../b/..file.md")).toBe("a/b/..file.md");
      expect(normaliseScratchpadPath("./notes/./sub.md")).toBe("notes/sub.md");
      expect(normaliseScratchpadPath("")).toBe("note.txt");
      expect(normaliseScratchpadPath("notes/\0a.md")).toBe("notes/a.md");
      expect(normaliseScratchpadPath("\0")).toBe("note.txt");
    });
  });

  describe("upsertScratchpadFile", () => {
    const emptySelectChain = () => ({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    });

    it("inserts or updates file atomically using onConflictDoUpdate", async () => {
      mockDb.select.mockReturnValueOnce(emptySelectChain());
      const insertChain = {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([
          { id: "sp-1", filePath: "notes/analysis.md", version: 1 },
        ]),
      };
      mockDb.insert.mockReturnValue(insertChain);

      const result = await upsertScratchpadFile({
        chatId: "chat-1",
        messageId: "msg-1",
        filePath: "notes/analysis.md",
        content: "Initial analysis",
        writtenByRole: "researcher",
      });

      expect(result).toEqual({
        id: "sp-1",
        filePath: "notes/analysis.md",
        version: 1,
      });
      expect(mockDb.insert).toHaveBeenCalled();
      expect(insertChain.onConflictDoUpdate).toHaveBeenCalled();
    });

    it("returns updated version on subsequent atomic upsert", async () => {
      mockDb.select.mockReturnValueOnce(emptySelectChain());
      const insertChain = {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([
          { id: "sp-1", filePath: "notes/analysis.md", version: 2 },
        ]),
      };
      mockDb.insert.mockReturnValue(insertChain);

      const result = await upsertScratchpadFile({
        chatId: "chat-1",
        messageId: "msg-1",
        filePath: "notes/analysis.md",
        content: "Updated analysis",
        writtenByRole: "reviewer",
      });

      expect(result).toEqual({
        id: "sp-1",
        filePath: "notes/analysis.md",
        version: 2,
      });
      expect(mockDb.insert).toHaveBeenCalled();
      expect(insertChain.onConflictDoUpdate).toHaveBeenCalled();
    });

    it("rejects content exceeding 1 MB limit", async () => {
      await expect(
        upsertScratchpadFile({
          chatId: "chat-1",
          messageId: "msg-1",
          filePath: "huge.txt",
          content: "a".repeat(1_000_001),
          writtenByRole: "worker",
        }),
      ).rejects.toThrow("1 MB");
    });

    it("enforces 50-file per-message cap for new files while allowing overwrites", async () => {
      const existingFifty = Array.from({ length: 50 }, (_, idx) => ({
        filePath: `file-${idx}.md`,
        sizeBytes: 100,
      }));
      mockDb.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(existingFifty),
      });

      await expect(
        upsertScratchpadFile({
          chatId: "chat-1",
          messageId: "msg-1",
          filePath: "file-51.md",
          content: "new",
          writtenByRole: "worker",
        }),
      ).rejects.toThrow(/50/);

      // Overwriting an existing file is still allowed at 50 files
      mockDb.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(existingFifty),
      });
      const insertChain = {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([
          { id: "sp-0", filePath: "file-0.md", version: 2 },
        ]),
      };
      mockDb.insert.mockReturnValue(insertChain);

      const updated = await upsertScratchpadFile({
        chatId: "chat-1",
        messageId: "msg-1",
        filePath: "file-0.md",
        content: "updated",
        writtenByRole: "worker",
      });
      expect(updated.version).toBe(2);
    });

    it("enforces 5 MB total byte cap per message while subtracting overwritten file bytes", async () => {
      mockDb.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          { filePath: "a.md", sizeBytes: 4_500_000 },
        ]),
      });

      await expect(
        upsertScratchpadFile({
          chatId: "chat-1",
          messageId: "msg-1",
          filePath: "b.md",
          content: "x".repeat(600_000),
          writtenByRole: "worker",
        }),
      ).rejects.toThrow(/5 MB/);

      // Overwriting a.md (sizeBytes: 0) with another file having null sizeBytes exercises || 0 fallbacks
      mockDb.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([
          { filePath: "a.md", sizeBytes: 0 },
          { filePath: "null.md", sizeBytes: null },
        ]),
      });
      const insertChain = {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([
          { id: "sp-a", filePath: "a.md", version: 2 },
        ]),
      };
      mockDb.insert.mockReturnValue(insertChain);

      const replaced = await upsertScratchpadFile({
        chatId: "chat-1",
        messageId: "msg-1",
        filePath: "a.md",
        content: "x".repeat(600_000),
        writtenByRole: "worker",
      });
      expect(replaced.filePath).toBe("a.md");
    });
  });

  describe("readScratchpadFile", () => {
    it("returns null when file does not exist", async () => {
      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await readScratchpadFile("msg-1", "notes/missing.md");
      expect(res).toBeNull();
    });

    it("returns record when file exists", async () => {
      const sample = {
        id: "sp-1",
        filePath: "notes/plan.md",
        content: "# Plan",
        writtenByRole: "planner",
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([sample]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await readScratchpadFile("msg-1", "notes/plan.md");
      expect(res).toEqual(sample);
    });
  });

  describe("listScratchpadFiles", () => {
    it("lists files with projected sizeBytes without transferring full content column", async () => {
      const sample = {
        id: "sp-1",
        filePath: "notes/plan.md",
        writtenByRole: "planner",
        version: 1,
        sizeBytes: 6,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([sample]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await listScratchpadFiles("msg-1");

      const selectFields = mockDb.select.mock.calls[0][0];
      expect(selectFields).toHaveProperty("sizeBytes");
      expect(selectFields).not.toHaveProperty("content");

      expect(res).toHaveLength(1);
      expect(res[0]?.sizeBytes).toBe(6);
      expect(res[0]?.filePath).toBe("notes/plan.md");
    });

    it("safely coerces string or null sizeBytes to number", async () => {
      const sample = {
        id: "sp-2",
        filePath: "notes/calc.md",
        writtenByRole: "researcher",
        version: 1,
        sizeBytes: "42",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const nullSample = {
        id: "sp-3",
        filePath: "notes/empty.md",
        writtenByRole: "researcher",
        version: 1,
        sizeBytes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const selectChain = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([sample, nullSample]),
      };
      mockDb.select.mockReturnValue(selectChain);

      const res = await listScratchpadFiles("msg-2");
      expect(res[0]?.sizeBytes).toBe(42);
      expect(res[1]?.sizeBytes).toBe(0);
    });
  });
});
