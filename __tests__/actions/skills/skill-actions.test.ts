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
    "limit",
    "insert",
    "values",
    "update",
    "set",
    "delete",
    "returning",
    "orderBy",
    "for",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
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

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-1" },
  }),
);
const mockListSharedRows = vi.hoisted(() => vi.fn().mockResolvedValue([]));

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));
vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
}));

const mockParser = vi.hoisted(() => ({
  createSkillZip: vi.fn().mockReturnValue(Buffer.from("fake-zip-binary")),
  extractSkillFromZip: vi.fn().mockReturnValue({
    name: "zip-skill",
    displayName: "Zip Skill",
    description: "Extracted from zip",
    content: "# Zip Skill",
    files: [],
  }),
  parseSkillMarkdown: vi.fn().mockReturnValue({
    name: "md-skill",
    displayName: "MD Skill",
    description: "Extracted from MD",
    content: "# MD Skill",
    files: [],
  }),
  sanitizeSkillSlug: vi.fn((slug: string) => slug),
}));

vi.mock("@/lib/skills/create-skill-zip", () => ({
  createSkillZip: mockParser.createSkillZip,
}));
vi.mock("@/lib/skills/extract-skill-from-zip", () => ({
  extractSkillFromZip: mockParser.extractSkillFromZip,
}));
vi.mock("@/lib/skills/parse-skill-markdown", () => ({
  parseSkillMarkdown: mockParser.parseSkillMarkdown,
}));
vi.mock("@/lib/skills/sanitize-skill-slug", () => ({
  sanitizeSkillSlug: mockParser.sanitizeSkillSlug,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { SKILL_BODY_MAX_BYTES, SKILL_BUNDLE_MAX_BYTES } from "@/config/skills";
import { createSkill } from "@/actions/skills/create-skill";
import { deleteSkill } from "@/actions/skills/delete-skill";
import { exportSkillZip } from "@/actions/skills/export-skill";
import { getSkill } from "@/actions/skills/get-skill";
import { importSkillFile } from "@/actions/skills/import-skill";
import { listSkills } from "@/actions/skills/list-skills";
import { toggleSkillEnabled } from "@/actions/skills/toggle-skill";
import { updateSkill } from "@/actions/skills/update-skill";
import { createSkillSchema, skillFileSchema } from "@/schemas/skill/skill";
import { SkillBundleBudgetError, SKILL_FILE_PATH_ERROR } from "@/schemas/skill/skill-file";

const SKILL_ID = "11111111-1111-4111-8111-111111111111";

const SAMPLE_SKILL = {
  id: SKILL_ID,
  userId: "user-1",
  name: "test-skill",
  displayName: "Test Skill",
  description: "A test skill",
  content: "# Instructions",
  files: [],
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Agent Skill Server Actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockParser.createSkillZip.mockReturnValue(Buffer.from("fake-zip-binary"));
    mockParser.extractSkillFromZip.mockReturnValue({
      name: "zip-skill",
      displayName: "Zip Skill",
      description: "Extracted from zip",
      content: "# Zip Skill",
      files: [],
    });
    mockParser.parseSkillMarkdown.mockReturnValue({
      name: "md-skill",
      displayName: "MD Skill",
      description: "Extracted from MD",
      content: "# MD Skill",
      files: [],
    });
    mockParser.sanitizeSkillSlug.mockImplementation((slug: string) => slug);
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.orderBy.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (fn: (tx: typeof chainable) => Promise<unknown>) => fn(chainable),
    );
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockListSharedRows.mockResolvedValue([]);
    vi.mocked(requireSession).mockResolvedValue({
      user: { id: "user-1", name: "Test User", email: "test@example.com" },
      session: { id: "session-1" },
    } as Awaited<ReturnType<typeof requireSession>>);
  });

  describe("createSkill", () => {
    it("creates a skill when name is unique", async () => {
      // Slug uniqueness check: not found
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await createSkill({
        name: "test-skill",
        displayName: "Test Skill",
        description: "A test skill",
        content: "# Instructions",
        files: [],
        enabled: true,
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
      expect(chainable.insert).toHaveBeenCalled();
    });

    it("returns error when skill name already exists", async () => {
      chainable.limit.mockResolvedValueOnce([{ id: "other-skill" }]);

      const res = await createSkill({
        name: "test-skill",
        displayName: "Test Skill",
        description: "A test skill",
        content: "# Instructions",
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "CONFLICT",
          message: 'A skill with name "test-skill" already exists.',
        }),
      });
    });

    it("returns INVALID_INPUT when createSkill input validation fails", async () => {
      const res = await createSkill({
        name: "",
        displayName: "Test Skill",
        description: "A test skill",
        content: "# Instructions",
      } as any);

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("handles SkillBundleBudgetError when thrown in createSkill", async () => {
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockImplementationOnce(() => {
        throw new SkillBundleBudgetError("Skill body exceeds 200000 characters limit.");
      });

      const res = await createSkill({
        name: "budget-skill",
        displayName: "Budget Skill",
        description: "A test skill",
        content: "# Instructions",
      });

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
      expect(res.error.message).toContain("exceeds");
    });

    it("preserves INVALID_INPUT from the create service", async () => {
      const error = {
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid skill files",
      } as const;
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockRejectedValueOnce(new AppException(error));

      await expect(createSkill({
        name: "invalid-skill",
        displayName: "Invalid Skill",
        description: "A test skill",
        content: "# Instructions",
      })).resolves.toEqual({
        ok: false,
        error,
      });
    });

    it("handles unexpected error rethrown in createSkill via defineAction", async () => {
      chainable.limit.mockRejectedValueOnce(new Error("Unexpected DB crash"));

      const res = await createSkill({
        name: "crash-skill",
        displayName: "Crash Skill",
        description: "A test skill",
        content: "# Instructions",
      });

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INTERNAL");
    });
  });

  describe("getSkill", () => {
    it("returns INVALID_INPUT for non-UUID skill id", async () => {
      const res = await getSkill("invalid-uuid");
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("returns skill row when found", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await getSkill(SKILL_ID);
      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
    });

    it("returns 'Not Found' when skill does not exist", async () => {
      chainable.limit.mockResolvedValueOnce([]);

      const res = await getSkill(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
    });

    it("returns requireAccess error when caller lacks read permission", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });

      const res = await getSkill(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
    });

    it("returns shared skill with owner name and access metadata for non-owners", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "viewer", ownerId: "owner-2" },
      });
      chainable.where
        .mockReturnValueOnce(chainable)
        .mockReturnValueOnce(chainable)
        .mockResolvedValueOnce([{ name: "Alex" }]);
      chainable.limit.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2" },
      ]);

      const res = await getSkill(SKILL_ID);
      expect(res).toEqual({
        ok: true,
        value: expect.objectContaining({
          id: SKILL_ID,
          access: { role: "viewer", ownerId: "owner-2", ownerName: "Alex" },
        }),
      });
    });

    it("falls back ownerName to 'Unknown' when owner row is missing", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-2" },
      });
      chainable.where
        .mockReturnValueOnce(chainable)
        .mockReturnValueOnce(chainable)
        .mockResolvedValueOnce([]);
      chainable.limit.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2" },
      ]);

      const res = await getSkill(SKILL_ID);
      expect(res).toEqual({
        ok: true,
        value: expect.objectContaining({
          access: { role: "editor", ownerId: "owner-2", ownerName: "Unknown" },
        }),
      });
    });
  });

  describe("listSkills", () => {
    it("returns all user skills ordered by updatedAt DESC", async () => {
      chainable.orderBy.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await listSkills();
      expect(result).toEqual({ ok: true, value: [SAMPLE_SKILL] });
    });
  });

  describe("toggleSkillEnabled", () => {
    it("returns INVALID_INPUT for non-UUID skill id", async () => {
      const res = await toggleSkillEnabled("invalid-uuid", true);
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("returns INVALID_INPUT for non-boolean enabled flag", async () => {
      const res = await toggleSkillEnabled(
        SKILL_ID,
        "true" as unknown as boolean,
      );
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("toggles enabled status and returns updated skill", async () => {
      const updated = { ...SAMPLE_SKILL, enabled: false };
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await toggleSkillEnabled(SKILL_ID, false);
      expect(result).toEqual({ ok: true, value: updated });
      expect(chainable.update).toHaveBeenCalled();
    });

    it("returns 'Not Found' when skill does not exist", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const res = await toggleSkillEnabled(SKILL_ID, false);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
    });

    it("returns FORBIDDEN when a non-owner attempts to toggle a shared skill", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });

      const res = await toggleSkillEnabled(SKILL_ID, false);
      expect(res).toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });
      expect(chainable.update).not.toHaveBeenCalled();
    });
  });

  describe("updateSkill", () => {
    it("returns INVALID_INPUT for non-UUID skill id", async () => {
      const res = await updateSkill("invalid-uuid", { displayName: "New" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("returns INVALID_INPUT when data validation fails", async () => {
      const res = await updateSkill(SKILL_ID, { name: "" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("handles SkillBundleBudgetError when thrown in updateSkill", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.returning.mockImplementationOnce(() => {
        throw new SkillBundleBudgetError("Skill files budget exceeded");
      });

      const res = await updateSkill(SKILL_ID, { displayName: "Budget" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
    });

    it("preserves INVALID_INPUT from the update service", async () => {
      const error = {
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid skill files",
      } as const;
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.returning.mockRejectedValueOnce(new AppException(error));

      await expect(updateSkill(SKILL_ID, { displayName: "Invalid Skill" })).resolves.toEqual({
        ok: false,
        error,
      });
    });

    it("handles unexpected error rethrown in updateSkill via defineAction", async () => {
      chainable.limit.mockRejectedValueOnce(new Error("Unexpected DB crash"));

      const res = await updateSkill(SKILL_ID, { displayName: "Crash" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INTERNAL");
    });

    it("updates all fields when provided and name is unique", async () => {
      // First probe resolves the row, second checks the new slug is free.
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.limit.mockResolvedValueOnce([]);
      const updated = {
        ...SAMPLE_SKILL,
        name: "new-name",
        displayName: "New Name",
        description: "New Desc",
        content: "New content",
        files: [{ path: "sub.md", content: "hi" }],
        enabled: false,
      };
      chainable.returning.mockResolvedValueOnce([updated]);

      const result = await updateSkill(SKILL_ID, {
        name: "new-name",
        displayName: "New Name",
        description: "New Desc",
        content: "New content",
        files: [{ path: "sub.md", content: "hi" }],
        enabled: false,
      });

      expect(result).toEqual({ ok: true, value: updated });
    });

    it("returns error when updated name collides with another skill", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.limit.mockResolvedValueOnce([{ id: "another-id" }]);

      const res = await updateSkill(SKILL_ID, { name: "colliding-name" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "CONFLICT",
          message: 'A skill with name "colliding-name" already exists.',
        }),
      });
    });

    it("updates without a slug check when name is omitted", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await updateSkill(SKILL_ID, {
        displayName: "Only Display Name",
        content: "Only Content",
        enabled: true,
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
      // One probe only: the ownership lookup, with no duplicate-slug probe.
      expect(chainable.limit).toHaveBeenCalledTimes(1);
    });

    it("updates even fields (name, description, files) while omitting odd fields", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await updateSkill(SKILL_ID, {
        name: "only-name",
        description: "Only Desc",
        files: [],
      });

      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
    });

    it("returns 'Not Found' when the skill is not visible to the user", async () => {
      chainable.limit.mockResolvedValueOnce([]);

      const res = await updateSkill(SKILL_ID, { displayName: "No Row" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
      expect(chainable.returning).not.toHaveBeenCalled();
    });

    it("ignores keys explicitly set to undefined when checking editor field allowlist", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-2" },
      });
      chainable.limit.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2" },
      ]);
      chainable.returning.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2", displayName: "Edited" },
      ]);

      const res = await updateSkill(SKILL_ID, {
        displayName: "Edited",
        enabled: undefined,
      });
      expect(res.ok).toBe(true);
    });

    it("returns 'Not Found' when the write returns no row", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);
      chainable.returning.mockResolvedValueOnce([]);

      const res = await updateSkill(SKILL_ID, { displayName: "No Row" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
    });

    it("returns requireAccess error when caller lacks update permission", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });

      const res = await updateSkill(SKILL_ID, { displayName: "Nope" });
      expect(res).toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });
    });

    it("rejects owner-only fields when an editor updates a shared skill", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-2" },
      });

      const res = await updateSkill(SKILL_ID, {
        displayName: "Allowed",
        enabled: false,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("FORBIDDEN");
      }
    });

    it("allows an editor to update allowlisted content fields against ownerId", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-2" },
      });
      chainable.limit.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2" },
      ]);
      chainable.returning.mockResolvedValueOnce([
        { ...SAMPLE_SKILL, userId: "owner-2", displayName: "Edited" },
      ]);

      const res = await updateSkill(SKILL_ID, {
        displayName: "Edited",
        content: "Updated instructions",
      });
      expect(res.ok).toBe(true);
    });
  });

  describe("deleteSkill", () => {
    it("deletes skill and reports the count", async () => {
      chainable.returning.mockResolvedValueOnce([{ id: SKILL_ID }]);

      const result = await deleteSkill(SKILL_ID);
      expect(result).toEqual({ ok: true, value: { deletedCount: 1 } });
    });

    it("deletes multiple skills in a single batch transaction", async () => {
      const SKILL_ID_2 = "22222222-2222-4222-8222-222222222222";
      chainable.returning.mockResolvedValueOnce([
        { id: SKILL_ID },
        { id: SKILL_ID_2 },
      ]);

      const result = await deleteSkill([SKILL_ID, SKILL_ID_2]);
      expect(result).toEqual({ ok: true, value: { deletedCount: 2 } });
      expect(chainable.transaction).toHaveBeenCalledTimes(1);
    });

    it("returns 'Not Found' when the skill is not visible to the user", async () => {
      chainable.returning.mockResolvedValueOnce([]);

      const res = await deleteSkill(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
    });

    it("returns zero without a query when given no ids", async () => {
      expect(await deleteSkill([])).toEqual({ ok: true, value: { deletedCount: 0 } });
      expect(chainable.limit).not.toHaveBeenCalled();
    });

    it("returns INVALID_INPUT for non-UUID or >100 skill ids", async () => {
      const badUuid = await deleteSkill("not-a-uuid");
      expect(badUuid.ok).toBe(false);
      if (!badUuid.ok) {
        expect(badUuid.error.code).toBe("INVALID_INPUT");
      }

      const tooMany = Array.from({ length: 101 }, () => SKILL_ID);
      const overCap = await deleteSkill(tooMany);
      expect(overCap.ok).toBe(false);
      if (!overCap.ok) {
        expect(overCap.error.code).toBe("INVALID_INPUT");
      }
    });
  });

  describe("exportSkillZip", () => {
    it("exports base64 zip successfully", async () => {
      chainable.limit.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await exportSkillZip(SKILL_ID);
      expect(result).toEqual({
        ok: true,
        value: {
          filename: "test-skill.zip",
          base64: Buffer.from("fake-zip-binary").toString("base64"),
        },
      });
      expect(mockParser.createSkillZip).toHaveBeenCalled();
    });

    it("handles null/falsy files array fallback in export", async () => {
      chainable.limit.mockResolvedValueOnce([{ ...SAMPLE_SKILL, files: null }]);

      const result = await exportSkillZip(SKILL_ID);
      expect(result).toEqual({
        ok: true,
        value: expect.objectContaining({ filename: "test-skill.zip" }),
      });
    });

    it("propagates Not Found error when skill does not exist", async () => {
      chainable.limit.mockResolvedValueOnce([]);

      const res = await exportSkillZip(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
      });
    });

    it("returns INVALID_INPUT for a malformed skill ID", async () => {
      const res = await exportSkillZip("not-a-uuid");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "INVALID_INPUT",
          message: "Invalid skill ID",
        }),
      });
    });

    it("propagates access error when requireAccess fails", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });

      const res = await exportSkillZip(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
    });

    it("returns FORBIDDEN when a non-owner attempts to export a shared skill", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: "owner-2" },
      });

      const res = await exportSkillZip(SKILL_ID);
      expect(res).toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });
      expect(chainable.select).not.toHaveBeenCalled();
    });
  });

  describe("importSkillFile", () => {
    it("returns INVALID_INPUT if no file is uploaded", async () => {
      const fd = new FormData();
      const res = await importSkillFile(fd);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "INVALID_INPUT",
          message: "No file uploaded",
        }),
      });
    });

    it("returns UNSUPPORTED_FILE_TYPE for unsupported file extensions", async () => {
      const fd = new FormData();
      fd.append(
        "file",
        new File([new Uint8Array(5)], "image.png", { type: "image/png" }),
      );
      const res = await importSkillFile(fd);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "UNSUPPORTED_FILE_TYPE",
          message: "Unsupported file format. Please upload a .md or .zip file.",
        }),
      });
    });

    it("imports .zip file and appends suffix if slug already exists", async () => {
      const fd = new FormData();
      fd.append(
        "file",
        new File([new Uint8Array(10)], "my-skill.zip", {
          type: "application/zip",
        }),
      );

      // Slug conflict check: existing found
      chainable.limit.mockResolvedValueOnce([{ id: "existing-id" }]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await importSkillFile(fd);
      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
      expect(mockParser.extractSkillFromZip).toHaveBeenCalled();
    });

    it("imports .md file without conflict", async () => {
      const fd = new FormData();
      fd.append(
        "file",
        new File(["# My Skill Content"], "skill.md", { type: "text/markdown" }),
      );

      // Slug conflict check: none found
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await importSkillFile(fd);
      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
      expect(mockParser.parseSkillMarkdown).toHaveBeenCalled();
    });

    it("imports .txt file and falls back to 'imported-skill' when slug is empty", async () => {
      mockParser.sanitizeSkillSlug.mockReturnValueOnce("");
      const fd = new FormData();
      fd.append(
        "file",
        new File(["# Text Content"], "skill.txt", { type: "text/plain" }),
      );

      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const result = await importSkillFile(fd);
      expect(result).toEqual({ ok: true, value: SAMPLE_SKILL });
    });

    it("returns error when imported skill body exceeds budget", async () => {
      mockParser.parseSkillMarkdown.mockReturnValueOnce({
        name: "big-body",
        displayName: "Big Body",
        description: "desc",
        content: "x".repeat(SKILL_BODY_MAX_BYTES + 1),
        files: [],
      });
      const fd = new FormData();
      fd.append("file", new File(["big"], "skill.md", { type: "text/markdown" }));

      const res = await importSkillFile(fd);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it("returns error when imported skill bundle exceeds budget", async () => {
      mockParser.extractSkillFromZip.mockReturnValueOnce({
        name: "big-bundle",
        displayName: "Big Bundle",
        description: "desc",
        content: "# Valid",
        files: [
          {
            path: "references/big.md",
            content: "x".repeat(SKILL_BUNDLE_MAX_BYTES + 1),
          },
        ],
      });
      const fd = new FormData();
      fd.append(
        "file",
        new File([new Uint8Array(10)], "skill.zip", { type: "application/zip" }),
      );

      const res = await importSkillFile(fd);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });
    });

    it.each([
      ERROR_CODE.INVALID_INPUT,
      ERROR_CODE.FILE_TOO_LARGE,
      ERROR_CODE.UNSUPPORTED_FILE_TYPE,
    ])("preserves the import parser failure %s", async (code) => {
      mockParser.parseSkillMarkdown.mockImplementationOnce(() => {
        throw new AppException({
          code,
          message: "Frontmatter parsing failed",
        });
      });
      const fd = new FormData();
      fd.append("file", new File(["bad"], "skill.md", { type: "text/markdown" }));

      const res = await importSkillFile(fd);
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe(code);
      expect(res.error.message).toBe("Frontmatter parsing failed");
    });

    it("handles non-Error thrown during importSkillFile", async () => {
      mockParser.parseSkillMarkdown.mockImplementationOnce(() => {
        throw new Error("Generic parser error");
      });
      const fdError = new FormData();
      fdError.append("file", new File(["bad"], "skill.md", { type: "text/markdown" }));

      const resError = await importSkillFile(fdError);
      expect(resError.ok).toBe(false);
      if (!resError.ok) {
        expect(resError.error.code).toBe("INVALID_INPUT");
        expect(resError.error.message).toBe("Generic parser error");
      }

      mockParser.parseSkillMarkdown.mockImplementationOnce(() => {
        throw "String error";
      });
      const fd = new FormData();
      fd.append("file", new File(["bad"], "skill.md", { type: "text/markdown" }));

      const res = await importSkillFile(fd);
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.code).toBe("INVALID_INPUT");
      expect(res.error.message).toBe("Failed to parse file");
    });

    it("rejects duplicate case-insensitive or ancestor-colliding bundled paths", async () => {
      mockParser.extractSkillFromZip.mockReturnValueOnce({
        name: "dup-bundle",
        displayName: "Dup Bundle",
        description: "desc",
        content: "# Valid",
        files: [
          { path: "references", content: "a" },
          { path: "references/guide.md", content: "b" },
        ],
      });
      const fd = new FormData();
      fd.append(
        "file",
        new File([new Uint8Array(10)], "dup.zip", { type: "application/zip" }),
      );
      const res = await importSkillFile(fd);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
    });

    it("rejects NUL bytes in imported skill content or files", async () => {
      mockParser.parseSkillMarkdown.mockReturnValueOnce({
        name: "nul-skill",
        displayName: "Nul Skill",
        description: "desc",
        content: "hello\u0000world",
        files: [],
      });
      const fd = new FormData();
      fd.append("file", new File(["hello"], "nul.md", { type: "text/markdown" }));
      const res = await importSkillFile(fd);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("INVALID_INPUT");
      }
    });

    it("caps displayName at 100 chars and description at 500 chars", async () => {
      mockParser.parseSkillMarkdown.mockReturnValueOnce({
        name: "long-meta",
        displayName: "D".repeat(150),
        description: "E".repeat(600),
        content: "# Valid",
        files: [],
      });
      chainable.limit.mockResolvedValueOnce([]);
      chainable.returning.mockResolvedValueOnce([SAMPLE_SKILL]);

      const fd = new FormData();
      fd.append("file", new File(["# Valid"], "long.md", { type: "text/markdown" }));
      await importSkillFile(fd);

      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: "D".repeat(100),
          description: "E".repeat(500),
        }),
      );
    });

    it("rejects when buffer.byteLength exceeds MAX_SKILL_IMPORT_FILE_BYTES even if file.size is spoofed", async () => {
      const bigBytes = new Uint8Array(2 * 1024 * 1024 + 10);
      const fakeFile = new File([bigBytes], "spoof.md", {
        type: "text/markdown",
      });
      Object.defineProperty(fakeFile, "size", { value: 100 });
      const fd = new FormData();
      fd.append("file", fakeFile);

      const res = await importSkillFile(fd);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("FILE_TOO_LARGE");
      }
    });

    it("rejects when file.size exceeds MAX_SKILL_IMPORT_FILE_BYTES and rejects empty SKILL.md content", async () => {
      const bigFile = new File(["x"], "huge.md", { type: "text/markdown" });
      Object.defineProperty(bigFile, "size", { value: 2 * 1024 * 1024 + 1 });
      const fdBig = new FormData();
      fdBig.append("file", bigFile);
      const resBig = await importSkillFile(fdBig);
      expect(resBig.ok).toBe(false);
      if (!resBig.ok) {
        expect(resBig.error.code).toBe("FILE_TOO_LARGE");
      }

      mockParser.parseSkillMarkdown.mockReturnValueOnce({
        name: "empty-body",
        displayName: "Empty Body",
        description: "desc",
        content: "   ",
        files: [],
      });
      const fdEmpty = new FormData();
      fdEmpty.append("file", new File(["   "], "empty.md", { type: "text/markdown" }));
      const resEmpty = await importSkillFile(fdEmpty);
      expect(resEmpty.ok).toBe(false);
      if (!resEmpty.ok) {
        expect(resEmpty.error.code).toBe("INVALID_INPUT");
      }
    });
  });

  describe("skillFileSchema validation", () => {
    it("rejects path traversal or invalid characters", () => {
      expect(
        skillFileSchema.safeParse({ path: "../secret.env", content: "data" })
          .success,
      ).toBe(false);
      expect(
        skillFileSchema.safeParse({ path: "foo\\bar.md", content: "data" })
          .success,
      ).toBe(false);
      expect(
        skillFileSchema.safeParse({ path: "dir/", content: "data" }).success,
      ).toBe(false);
    });

    it("normalizes and accepts valid relative file paths", () => {
      const parsed = skillFileSchema.safeParse({
        path: "references/guide.md",
        content: "data",
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.path).toBe("references/guide.md");
      }
    });

    it("rejects SKILL.md as a bundled reference file", () => {
      expect(
        skillFileSchema.safeParse({ path: "skill.md", content: "data" })
          .success,
      ).toBe(false);
      expect(
        skillFileSchema.safeParse({ path: "SKILL.md", content: "data" })
          .success,
      ).toBe(false);
    });
  });
});
