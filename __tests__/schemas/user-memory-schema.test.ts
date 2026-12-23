import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import {
  MAX_USER_MEMORIES,
  MEMORY_RETRIEVAL_LIMIT,
  createMemorySchema,
  deleteMemoriesSchema,
  saveMemoryToolSchema,
  updateMemorySchema,
} from "@/schemas/memory/memory";

describe("userMemory Schema & Validation", () => {
  it("defines the expected table columns, FK cascade, and partial unique indexes", () => {
    expect(userMemory).toBeDefined();
    expect(userMemory.id).toBeDefined();
    expect(userMemory.userId).toBeDefined();
    expect(userMemory.projectId).toBeDefined();
    expect(userMemory.content).toBeDefined();
    expect(userMemory.createdAt).toBeDefined();
    expect(userMemory.updatedAt).toBeDefined();

    const config = getTableConfig(userMemory);
    const projectFk = config.foreignKeys.find((fk) =>
      fk.reference().columns.some((col) => col.name === "project_id"),
    );
    expect(projectFk).toBeDefined();
    expect(projectFk?.onDelete).toBe("cascade");
    expect(projectFk?.reference().foreignTable).toBeDefined();

    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("user_memory_user_id_updated_at_idx");
    expect(indexNames).toContain("user_memory_project_id_updated_at_idx");
    expect(indexNames).toContain("user_memory_user_global_lower_content_idx");
    expect(indexNames).toContain("user_memory_user_project_lower_content_idx");
  });

  it("exports expected memory limits", () => {
    expect(MAX_USER_MEMORIES).toBe(500);
    expect(MEMORY_RETRIEVAL_LIMIT).toBe(20);
  });

  describe("createMemorySchema", () => {
    it("accepts valid content", () => {
      const parsed = createMemorySchema.parse({
        content: "User prefers TypeScript over JavaScript.",
      });
      expect(parsed.content).toBe("User prefers TypeScript over JavaScript.");
    });

    it("trims whitespace from content", () => {
      const parsed = createMemorySchema.parse({
        content: "   Clean code preference   ",
      });
      expect(parsed.content).toBe("Clean code preference");
    });

    it("rejects empty content", () => {
      expect(() => createMemorySchema.parse({ content: "   " })).toThrow();
    });

    it("rejects content exceeding max length", () => {
      const longContent = "a".repeat(2001);
      expect(() => createMemorySchema.parse({ content: longContent })).toThrow();
    });

    it("accepts optional nullable projectId UUID", () => {
      const projectId = crypto.randomUUID();
      expect(
        createMemorySchema.parse({ content: "Project fact", projectId })
          .projectId,
      ).toBe(projectId);
      expect(
        createMemorySchema.parse({ content: "Global fact", projectId: null })
          .projectId,
      ).toBeNull();
      expect(
        createMemorySchema.parse({ content: "Global fact" }).projectId,
      ).toBeUndefined();
    });

    it("rejects invalid projectId UUID", () => {
      expect(() =>
        createMemorySchema.parse({
          content: "Fact",
          projectId: "not-a-uuid",
        }),
      ).toThrow();
    });
  });

  describe("updateMemorySchema", () => {
    it("accepts valid id and content", () => {
      const id = crypto.randomUUID();
      const parsed = updateMemorySchema.parse({
        id,
        content: "Updated preference.",
      });
      expect(parsed.id).toBe(id);
      expect(parsed.content).toBe("Updated preference.");
    });

    it("rejects invalid UUID", () => {
      expect(() =>
        updateMemorySchema.parse({ id: "invalid-id", content: "Valid" }),
      ).toThrow();
    });
  });

  describe("deleteMemoriesSchema", () => {
    it("accepts valid array of UUIDs", () => {
      const id1 = crypto.randomUUID();
      const id2 = crypto.randomUUID();
      const parsed = deleteMemoriesSchema.parse({ ids: [id1, id2] });
      expect(parsed.ids).toEqual([id1, id2]);
    });

    it("accepts a single UUID in array", () => {
      const id = crypto.randomUUID();
      const parsed = deleteMemoriesSchema.parse({ ids: [id] });
      expect(parsed.ids).toEqual([id]);
    });

    it("rejects empty array", () => {
      expect(() => deleteMemoriesSchema.parse({ ids: [] })).toThrow();
    });

    it("rejects non-UUID items in array", () => {
      expect(() =>
        deleteMemoriesSchema.parse({ ids: ["not-a-uuid"] }),
      ).toThrow();
    });

    it("accepts up to MAX_USER_MEMORIES (500) UUIDs", () => {
      const ids = Array.from({ length: 500 }, () => crypto.randomUUID());
      const parsed = deleteMemoriesSchema.parse({ ids });
      expect(parsed.ids).toHaveLength(500);
    });

    it("rejects more than MAX_USER_MEMORIES (501) UUIDs", () => {
      const ids = Array.from({ length: 501 }, () => crypto.randomUUID());
      expect(() => deleteMemoriesSchema.parse({ ids })).toThrow();
    });
  });

  describe("saveMemoryToolSchema", () => {
    it("validates content argument for LLM tool invocation", () => {
      const parsed = saveMemoryToolSchema.parse({
        content: "User works at Acme Corp.",
      });
      expect(parsed.content).toBe("User works at Acme Corp.");
    });

    it("rejects empty memory content", () => {
      expect(() => saveMemoryToolSchema.parse({ content: "" })).toThrow();
    });

    it("accepts optional scope enum values project and global", () => {
      expect(
        saveMemoryToolSchema.parse({
          content: "Use Drizzle ORM",
          scope: "project",
        }).scope,
      ).toBe("project");
      expect(
        saveMemoryToolSchema.parse({
          content: "Prefer concise answers",
          scope: "global",
        }).scope,
      ).toBe("global");
      expect(
        saveMemoryToolSchema.parse({ content: "Default scope" }).scope,
      ).toBeUndefined();
    });

    it("rejects invalid scope values", () => {
      expect(() =>
        saveMemoryToolSchema.parse({ content: "Fact", scope: "team" }),
      ).toThrow();
    });
  });
});

