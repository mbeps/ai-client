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

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "where",
    "insert",
    "values",
    "update",
    "set",
    "delete",
    "returning",
    "orderBy",
    "transaction",
    "$dynamic",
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
const mockListSharedRows = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
}));

vi.mock("@/lib/knowledgebase/filter-owned-kb-ids", () => ({
  filterOwnedKbIds: vi.fn(async (_userId: string, kbIds: string[]) => kbIds),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "@/actions/projects/create-project";
import { deleteProject } from "@/actions/projects/delete-project";
import { listProjects } from "@/actions/projects/list-projects";
import { renameProject } from "@/actions/projects/rename-project";
import { updateProject } from "@/actions/projects/update-project";
import { DEFAULT_ENABLED_TOOLS } from "@/config/tools";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const KB_ID = "22222222-2222-4222-8222-222222222222";

const SAMPLE_PROJECT = {
  id: PROJECT_ID,
  userId: "user-1",
  name: "Test Project",
  description: "A test project",
  globalPrompt: "System prompt",
  tools: ["web_search"],
  knowledgebaseId: KB_ID,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Project Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.orderBy.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(async (cb: (tx: any) => any) =>
      cb(chainable),
    );
  });

  describe("createProject", () => {
    it("creates a project with all optional fields provided", async () => {
      chainable.where.mockResolvedValueOnce([{ total: 0 }]); // per-user project cap count
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      const result = await createProject({
        name: "Test Project",
        description: "A test project",
        globalPrompt: "System prompt",
        tools: ["web_search"],
        knowledgebaseId: KB_ID,
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_PROJECT });
      expect(chainable.insert).toHaveBeenCalled();
    });

    it("creates a project with only name and defaults optional fields to null / [] / DEFAULT_ENABLED_TOOLS", async () => {
      chainable.where.mockResolvedValueOnce([{ total: 0 }]); // per-user project cap count
      const minimalProject = {
        ...SAMPLE_PROJECT,
        description: null,
        globalPrompt: null,
        tools: [...DEFAULT_ENABLED_TOOLS],
        knowledgebaseId: null,
      };
      chainable.returning.mockResolvedValueOnce([minimalProject]);

      const result = await createProject({
        name: "Test Project",
      });

      expect(result).toEqual({ ok: true, value: minimalProject });
      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          description: null,
          globalPrompt: null,
          tools: [...DEFAULT_ENABLED_TOOLS],
          skillMode: "dynamic",
          skillIds: [],
          knowledgebaseId: null,
          userId: "user-1",
        }),
      );
    });

    it("stores empty tools array when explicitly supplied", async () => {
      chainable.where.mockResolvedValueOnce([{ total: 0 }]); // per-user project cap count
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      await createProject({
        name: "Test Project",
        tools: [],
      });

      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          tools: [],
        }),
      );
    });

    it("stores skillMode and skillIds when supplied", async () => {
      chainable.where.mockResolvedValueOnce([{ total: 0 }]); // per-user project cap count
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      await createProject({
        name: "Test Project",
        skillMode: "specific",
        skillIds: ["skill-1"],
      });

      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          skillMode: "specific",
          skillIds: ["skill-1"],
        }),
      );
    });
  });

  describe("deleteProject", () => {
    it("deletes project and unbinds skills/prompts in one transaction (chats rely on FK SET NULL)", async () => {
      chainable.returning.mockResolvedValueOnce([{ id: PROJECT_ID }]);

      const result = await deleteProject(PROJECT_ID);
      expect(result).toEqual({ ok: true, value: { deletedCount: 1 } });
      // Only the skill + prompt array unbinds; chat.project_id is FK ON DELETE SET NULL.
      expect(chainable.update).toHaveBeenCalledTimes(2);
      expect(chainable.delete).toHaveBeenCalled();
    });

    it("returns deletedCount 0 for an empty ID array", async () => {
      const result = await deleteProject([]);
      expect(result).toEqual({ ok: true, value: { deletedCount: 0 } });
      expect(chainable.transaction).not.toHaveBeenCalled();
    });

    it("returns INVALID_INPUT for malformed IDs", async () => {
      const result = await deleteProject(["not-a-uuid"]);
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it("returns NOT_FOUND when no owned projects match", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const result = await deleteProject([PROJECT_ID]);
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
      expect(chainable.update).not.toHaveBeenCalled();
    });
  });

  describe("listProjects", () => {
    it("returns all user projects ordered by updatedAt DESC", async () => {
      chainable.orderBy.mockResolvedValueOnce([SAMPLE_PROJECT]);

      const result = await listProjects();
      expect(result).toEqual({ ok: true, value: [SAMPLE_PROJECT] });
    });
  });

  describe("renameProject", () => {
    it("renames project successfully", async () => {
      const renamed = { ...SAMPLE_PROJECT, name: "Renamed Project" };
      chainable.returning.mockResolvedValueOnce([renamed]);

      const result = await renameProject(PROJECT_ID, "Renamed Project");
      expect(result).toEqual({ ok: true, value: renamed });
    });

    it("returns INVALID_INPUT for malformed project ID", async () => {
      const result = await renameProject("not-a-uuid", "Renamed Project");
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it("returns INVALID_INPUT for invalid project name", async () => {
      const result = await renameProject(PROJECT_ID, "");
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it("propagates access error when requireAccess fails", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });

      const result = await renameProject(PROJECT_ID, "Renamed Project");
      expect(result).toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });
    });

    it("returns NOT_FOUND when project row is missing on update", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const result = await renameProject(PROJECT_ID, "Renamed Project");
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
    });
  });

  describe("updateProject", () => {
    it("updates all fields when provided", async () => {
      const updated = {
        ...SAMPLE_PROJECT,
        name: "Updated Project",
        description: "New Desc",
        globalPrompt: "New Prompt",
        tools: ["calc"],
        knowledgebaseId: null,
      };
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateProject(PROJECT_ID, {
        name: "Updated Project",
        description: "New Desc",
        globalPrompt: "New Prompt",
        tools: ["calc"],
        knowledgebaseId: null,
      });

      expect(result).toEqual({ ok: true, value: updated });
    });

    it("updates even fields (name, globalPrompt, knowledgebaseId)", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      const result = await updateProject(PROJECT_ID, {
        name: "Updated Name",
        globalPrompt: "Prompt Only",
        knowledgebaseId: KB_ID,
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_PROJECT });
    });

    it("updates odd fields (description, tools)", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      const result = await updateProject(PROJECT_ID, {
        description: "Desc Only",
        tools: [],
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_PROJECT });
    });

    it("updates optional values with null for nullable fields", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      const result = await updateProject(PROJECT_ID, {
        knowledgebaseId: null,
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_PROJECT });
    });

    it("returns NOT_FOUND when updated row is not found", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const res = await updateProject(PROJECT_ID, { name: "Non-existent" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND" }),
      });
    });

    it("omits skillMode and skillIds when not supplied in partial update", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      await updateProject(PROJECT_ID, { name: "Name Only" });

      const values = chainable.set.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(values.name).toBe("Name Only");
      expect("skillMode" in values).toBe(false);
      expect("skillIds" in values).toBe(false);
    });

    it("maps skillMode and skillIds when supplied", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      await updateProject(PROJECT_ID, {
        skillMode: "none",
        skillIds: ["skill-1", "skill-2"],
      });

      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({
          skillMode: "none",
          skillIds: ["skill-1", "skill-2"],
        }),
      );
    });

    it("maps description and globalPrompt when supplied", async () => {
      chainable.returning.mockResolvedValueOnce([SAMPLE_PROJECT]);

      await updateProject(PROJECT_ID, {
        description: "Mapped description",
        globalPrompt: "Mapped global prompt",
      });

      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "Mapped description",
          globalPrompt: "Mapped global prompt",
        }),
      );
    });
  });
});
