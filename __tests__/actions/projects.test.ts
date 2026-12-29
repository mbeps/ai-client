import { AppException } from "@/lib/error/app-exception";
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
vi.mock("@/lib/knowledgebase/filter-owned-kb-ids", () => ({
  filterOwnedKbIds: vi.fn(async (_userId: string, kbIds: string[]) => kbIds),
}));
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

// ── chainable DB mock ─────────────────────────────────────────────────────────
const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "leftJoin",
    "limit",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m] = vi.fn();
  }
  c.where = vi.fn().mockImplementation(() => c);
  c.orderBy = vi.fn().mockImplementation(() => c);
  c.limit = vi.fn().mockImplementation(() => c);
  c.offset = vi.fn().mockImplementation(() => c);
  c.$dynamic = vi.fn().mockImplementation(() => c);
  c.for = vi.fn().mockResolvedValue([]);
  c.execute = vi.fn().mockResolvedValue([]);
  c.returning = vi.fn();
  c.transaction = vi.fn();

  for (const m of [
    "select",
    "from",
    "leftJoin",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m].mockImplementation(() => c);
  }
  c.orderBy.mockResolvedValue([]);
  c.returning.mockResolvedValue([]);
  c.transaction.mockImplementation(
    async (fn: (tx: typeof c) => Promise<unknown>) => fn(c),
  );
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { createProject } from "@/actions/projects/create-project";
import { deleteProject } from "@/actions/projects/delete-project";
import { listProjects } from "@/actions/projects/list-projects";
import { renameProject } from "@/actions/projects/rename-project";
import { updateProject } from "@/actions/projects/update-project";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { requireSession } from "@/lib/auth/require-session";

const PROJECT_ROW = {
  id: "proj-1",
  name: "Test Project",
  description: null,
  globalPrompt: null,
  userId: "user-1",
  createdAt: new Date("2024-01-01"),
  updatedAt: new Date("2024-01-01"),
};

beforeEach(() => {
  vi.resetAllMocks();
  mockRequireAccess.mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-1" },
  });
  mockListSharedRows.mockResolvedValue([]);
  chainable.select.mockReturnValue(chainable);
  chainable.from.mockReturnValue(chainable);
  chainable.leftJoin.mockReturnValue(chainable);
  chainable.limit.mockReturnValue(chainable);
  chainable.insert.mockReturnValue(chainable);
  chainable.values.mockReturnValue(chainable);
  chainable.update.mockReturnValue(chainable);
  chainable.set.mockReturnValue(chainable);
  chainable.delete.mockReturnValue(chainable);
  chainable.where.mockImplementation(() => chainable);
  chainable.$dynamic.mockImplementation(() => chainable);
  chainable.orderBy.mockResolvedValue([]);
  chainable.returning.mockResolvedValue([]);
  chainable.transaction.mockImplementation(
    async (fn: (tx: typeof chainable) => Promise<unknown>) => fn(chainable),
  );
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: {
      id: "session-1",
      token: "tok",
      userId: "user-1",
      expiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
    },
  } as Awaited<ReturnType<typeof requireSession>>);
});

// ── createProject ─────────────────────────────────────────────────────────────
describe("createProject", () => {
  it("inserts a project and returns the new row", async () => {
    chainable.where.mockResolvedValueOnce([{ total: 0 }]);
    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    const result = await createProject({ name: "Test Project" });
    expect(result).toEqual({ ok: true, value: PROJECT_ROW });
    expect(chainable.insert).toHaveBeenCalledOnce();
    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Test Project", userId: "user-1" }),
    );
  });

  it("stores description and globalPrompt when provided", async () => {
    chainable.where.mockResolvedValueOnce([{ total: 0 }]);
    chainable.returning.mockResolvedValueOnce([
      { ...PROJECT_ROW, description: "Desc", globalPrompt: "System prompt" },
    ]);
    await createProject({
      name: "Test Project",
      description: "Desc",
      globalPrompt: "System prompt",
      promptMode: "specific",
      promptIds: ["p-1", "p-2"],
    });
    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Desc",
        globalPrompt: "System prompt",
        promptMode: "specific",
        promptIds: ["p-1", "p-2"],
      }),
    );
  });

  it("sets description and globalPrompt to null when omitted", async () => {
    chainable.where.mockResolvedValueOnce([{ total: 0 }]);
    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    await createProject({ name: "Test Project" });
    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ description: null, globalPrompt: null }),
    );
  });

  it("returns INVALID_INPUT when name is empty", async () => {
    const res = await createProject({ name: "" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns INVALID_INPUT when name exceeds 100 characters", async () => {
    const res = await createProject({ name: "n".repeat(101) });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns UNAUTHORIZED when unauthenticated", async () => {
    vi.mocked(requireSession).mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await createProject({ name: "Test" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED" }),
    });
  });
});

// ── listProjects ──────────────────────────────────────────────────────────────
describe("listProjects", () => {
  it("returns all projects for the user", async () => {
    chainable.orderBy.mockResolvedValueOnce([PROJECT_ROW]);
    const result = await listProjects();
    expect(result).toEqual({ ok: true, value: [PROJECT_ROW] });
    expect(chainable.select).toHaveBeenCalledOnce();
  });

  it("returns an empty array when user has no projects", async () => {
    chainable.orderBy.mockResolvedValueOnce([]);
    expect(await listProjects()).toEqual({ ok: true, value: [] });
  });

  it("returns UNAUTHORIZED when unauthenticated", async () => {
    vi.mocked(requireSession).mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await listProjects();
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED" }),
    });
  });
});

// ── deleteProject ─────────────────────────────────────────────────────────────
describe("deleteProject", () => {
  const VALID_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d479";

  it("runs a transaction to delete project and unlink skills and prompts (DB-08)", async () => {
    chainable.returning.mockResolvedValueOnce([{ id: VALID_UUID }]);
    await expect(deleteProject(VALID_UUID)).resolves.toEqual({
      ok: true,
      value: { deletedCount: 1 },
    });
    expect(chainable.transaction).toHaveBeenCalledOnce();
    expect(chainable.update).toHaveBeenCalledTimes(2);
    expect(chainable.update).toHaveBeenCalledWith(skill);
    expect(chainable.update).toHaveBeenCalledWith(prompt);
    expect(chainable.delete).toHaveBeenCalledOnce(); // delete project
  });

  it("returns UNAUTHORIZED when unauthenticated", async () => {
    vi.mocked(requireSession).mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await deleteProject(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED" }),
    });
  });

  it("propagates transaction errors as INTERNAL", async () => {
    chainable.transaction.mockRejectedValueOnce(new Error("DB error"));
    const res = await deleteProject(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INTERNAL" }),
    });
  });
});

// ── renameProject ─────────────────────────────────────────────────────────────
describe("renameProject", () => {
  const VALID_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d479";

  it("updates the project name and returns the updated row", async () => {
    const updated = { ...PROJECT_ROW, name: "Renamed Project" };
    chainable.returning.mockResolvedValueOnce([updated]);
    const result = await renameProject(VALID_UUID, "Renamed Project");
    expect(result).toEqual({ ok: true, value: updated });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Renamed Project" }),
    );
  });

  it("returns NOT_FOUND when project does not exist or is not owned", async () => {
    chainable.returning.mockResolvedValueOnce([]);
    const res = await renameProject(VALID_UUID, "Renamed");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
  });

  it("returns INVALID_INPUT when name is empty", async () => {
    const res = await renameProject(VALID_UUID, "");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns INVALID_INPUT when projectId is not a UUID", async () => {
    const res = await renameProject("bad-id", "New Name");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns UNAUTHORIZED when unauthenticated", async () => {
    vi.mocked(requireSession).mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await renameProject(VALID_UUID, "New Name");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED" }),
    });
  });
});

// ── updateProject ─────────────────────────────────────────────────────────────
describe("updateProject", () => {
  const VALID_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d479";

  it("updates project fields and returns the updated row", async () => {
    const updated = {
      ...PROJECT_ROW,
      name: "Updated",
      globalPrompt: "New prompt",
    };
    chainable.returning.mockResolvedValueOnce([updated]);
    const result = await updateProject(VALID_UUID, {
      name: "Updated",
      globalPrompt: "New prompt",
    });
    expect(result).toEqual({ ok: true, value: updated });
    expect(chainable.update).toHaveBeenCalledOnce();
  });

  it("updates optional fields (description, tools, skillMode, skillIds, knowledgebaseId)", async () => {
    const KB_UUID = "11111111-1111-4111-8111-111111111111";
    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    await updateProject(VALID_UUID, {
      description: "Updated desc",
      tools: ["tool-1"],
      skillMode: "specific",
      skillIds: ["skill-1"],
      knowledgebaseId: KB_UUID,
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Updated desc",
        tools: ["tool-1"],
        skillMode: "specific",
        skillIds: ["skill-1"],
        knowledgebaseId: KB_UUID,
      }),
    );
  });

  it("updates knowledgebaseId to null and accepts empty payload", async () => {
    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    await updateProject(VALID_UUID, {
      promptMode: "none",
      promptIds: [],
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        promptMode: "none",
        promptIds: [],
      }),
    );

    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    await updateProject(VALID_UUID, {
      knowledgebaseId: null,
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: null,
      }),
    );

    chainable.returning.mockResolvedValueOnce([PROJECT_ROW]);
    await updateProject(VALID_UUID, {});
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        updatedAt: expect.any(Date),
      }),
    );
  });

  it("returns NOT_FOUND when project is missing or not owned", async () => {
    chainable.returning.mockResolvedValueOnce([]);
    const res = await updateProject(VALID_UUID, { name: "Updated" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
  });

  it("returns INVALID_INPUT when projectId is not a UUID", async () => {
    const res = await updateProject("bad-id", { name: "Updated" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns UNAUTHORIZED when unauthenticated", async () => {
    vi.mocked(requireSession).mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await updateProject(VALID_UUID, { name: "Updated" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED" }),
    });
  });

  it("returns INVALID_INPUT when update payload fails schema validation", async () => {
    const res = await updateProject(VALID_UUID, { name: "" });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });

    const rootBadUpdate = await updateProject(VALID_UUID, null as never);
    expect(rootBadUpdate).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });

    const rootBadCreate = await createProject(null as never);
    expect(rootBadCreate).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("validates and updates subagentIds when provided", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: VALID_UUID, name: "Leaf", subagentIds: [] },
    ]);
    chainable.returning.mockResolvedValueOnce([
      { ...PROJECT_ROW, subagentIds: [VALID_UUID] },
    ]);
    const res = await updateProject(VALID_UUID, { subagentIds: [VALID_UUID] });
    expect(res.ok).toBe(true);
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ subagentIds: [VALID_UUID] }),
    );
  });

  it("rejects subagentIds when target is an orchestrator agent", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: VALID_UUID, name: "Orchestrator", subagentIds: ["other-id"] },
    ]);
    const res = await updateProject(VALID_UUID, { subagentIds: [VALID_UUID] });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("validates subagentIds in createProject and rejects invalid target", async () => {
    chainable.where.mockResolvedValueOnce([{ total: 0 }]);
    chainable.for.mockResolvedValueOnce([]);
    const badRes = await createProject({
      name: "Proj",
      subagentIds: [VALID_UUID],
    });
    expect(badRes).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.insert).not.toHaveBeenCalled();

    chainable.where.mockResolvedValueOnce([{ total: 0 }]);
    chainable.returning.mockResolvedValueOnce([
      { ...PROJECT_ROW, subagentIds: ["builtin:researcher"] },
    ]);
    const okRes = await createProject({
      name: "Proj",
      subagentIds: ["builtin:researcher"],
    });
    expect(okRes.ok).toBe(true);
  });

  it("listProjects includes shared projects sorted by updatedAt descending", async () => {
    const sharedProj = {
      ...PROJECT_ROW,
      id: "shared-proj-1",
      userId: "owner-1",
      updatedAt: new Date("2026-02-01T00:00:00.000Z"),
    };
    const access = {
      role: "editor" as const,
      ownerId: "owner-1",
      ownerName: "Alex",
    };
    chainable.orderBy.mockResolvedValueOnce([
      { ...PROJECT_ROW, updatedAt: new Date("2026-01-01T00:00:00.000Z") },
    ]);
    mockListSharedRows.mockResolvedValueOnce([
      { entity: sharedProj, access },
    ]);

    const res = await listProjects();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value[0]).toMatchObject({ id: "shared-proj-1", access });
    }
  });
});
