import { beforeEach, describe, expect, it, vi } from "vitest";
import { SKILL_BODY_MAX_BYTES, SKILL_BUNDLE_MAX_BYTES } from "@/config/skills";
import { SkillBundleBudgetError } from "@/schemas/skill/skill-file";

// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: { DATABASE_URL: "postgresql://test:test@localhost:5432/test" },
}));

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
  c.transaction = vi.fn().mockImplementation(async (cb: (tx: any) => Promise<any>) => cb(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockListSharedRows = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
}));

import {
  createSkillForUser,
  deleteSkillsForUser,
  getSkillForUser,
  listSkillsForUser,
  updateSkillForUser,
} from "@/lib/skills/skill-crud-service";
import {
  deleteSkillFileForUser,
} from "@/lib/skills/delete-skill-file";
import {
  readSkillFileForUser,
} from "@/lib/skills/read-skill-file";
import {
  writeSkillFileForUser,
} from "@/lib/skills/write-skill-file";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user-1",
  name: "clean-code",
  displayName: "Clean Code",
  description: "Write clean code",
  content: "Use descriptive names.",
  files: [] as { path: string; content: string }[],
  enabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

/**
 * The ownership probe and the duplicate-slug probe both terminate on `limit`.
 * A per-test queue lets a test say "the row exists" for the first call and
 * "no other row holds this name" for the second, which is what production does.
 */
const limitQueue = vi.hoisted(() => ({ rows: [] as unknown[][] }));

beforeEach(() => {
  for (const fn of Object.values(chainable)) fn.mockClear();
  limitQueue.rows = [];
  chainable.limit.mockImplementation(() => {
    const next = limitQueue.rows.shift();
    return Promise.resolve(next ?? [row]);
  });
  chainable.returning.mockResolvedValue([row]);
  chainable.orderBy.mockResolvedValue([row]);
  chainable.delete.mockReturnValue(chainable);
  chainable.where.mockReturnValue(chainable);
  mockListSharedRows.mockResolvedValue([]);
});

describe("getSkillForUser", () => {
  it("resolves by name for the owning user", async () => {
    expect((await getSkillForUser("user-1", "clean-code"))?.id).toBe(row.id);
  });

  it("resolves by uuid for the owning user", async () => {
    expect((await getSkillForUser("user-1", row.id))?.id).toBe(row.id);
  });

  it("returns null when the row is not visible to this user", async () => {
    limitQueue.rows = [[]];
    expect(await getSkillForUser("user-2", row.id)).toBeNull();
  });
});

describe("listSkillsForUser", () => {
  it("returns the rows for the user including shared skills sorted by updatedAt desc", async () => {
    const olderOwn = { ...row, id: "own-1", updatedAt: new Date("2024-01-01") };
    const newerShared = {
      ...row,
      id: "shared-1",
      userId: "user-2",
      updatedAt: new Date("2024-01-02"),
    };
    const access = {
      role: "user" as const,
      ownerId: "user-2",
      ownerName: "Alex",
    };
    chainable.orderBy.mockResolvedValueOnce([olderOwn]);
    mockListSharedRows.mockResolvedValueOnce([{ entity: newerShared, access }]);

    const result = await listSkillsForUser("user-1");
    expect(result).toEqual([{ ...newerShared, access }, olderOwn]);
    expect(mockListSharedRows).toHaveBeenCalledWith("skill", "user-1");
  });
});

describe("createSkillForUser", () => {
  it("inserts with the supplied userId and returns the row", async () => {
    // create makes exactly one probe: the duplicate-slug check.
    limitQueue.rows = [[]];
    const created = await createSkillForUser("user-1", {
      name: "new-skill",
      displayName: "Clean Code",
      description: "d",
      content: "c",
    });
    expect(chainable.insert).toHaveBeenCalledWith(expect.anything());
    expect(created.id).toBe(row.id);
  });

  it("refuses a duplicate slug with the existing message", async () => {
    limitQueue.rows = [[{ id: "other" }]];
    await expect(
      createSkillForUser("user-1", {
        name: "clean-code",
        displayName: "Clean Code",
        description: "d",
        content: "c",
      }),
    ).rejects.toThrow('A skill with name "clean-code" already exists.');
  });

  it("refuses body exceeding budget with SkillBundleBudgetError", async () => {
    limitQueue.rows = [[]];
    await expect(
      createSkillForUser("user-1", {
        name: "oversized-skill",
        displayName: "Oversized Skill",
        description: "d",
        content: "a".repeat(SKILL_BODY_MAX_BYTES + 1),
      }),
    ).rejects.toThrow(SkillBundleBudgetError);
  });

  it("refuses bundled files exceeding budget with SkillBundleBudgetError", async () => {
    limitQueue.rows = [[]];
    await expect(
      createSkillForUser("user-1", {
        name: "oversized-bundle",
        displayName: "Oversized Bundle",
        description: "d",
        content: "valid",
        files: [{ path: "ref.md", content: "a".repeat(SKILL_BUNDLE_MAX_BYTES + 1) }],
      }),
    ).rejects.toThrow(SkillBundleBudgetError);
  });

  it("verifies scoped projectIds and agentIds ownership and rejects missing entities", async () => {
    chainable.where.mockResolvedValueOnce([{ id: "proj-1" }]);
    chainable.where.mockResolvedValueOnce([{ id: "agent-1" }]);
    limitQueue.rows = [[]];
    await createSkillForUser("user-1", {
      name: "scoped-skill",
      displayName: "Scoped Skill",
      description: "d",
      content: "c",
      projectIds: ["proj-1"],
      agentIds: ["agent-1"],
    });
    expect(chainable.insert).toHaveBeenCalled();

    chainable.where.mockResolvedValueOnce([]);
    await expect(
      createSkillForUser("user-1", {
        name: "bad-proj",
        displayName: "Bad Proj",
        description: "d",
        content: "c",
        projectIds: ["missing-proj"],
      }),
    ).rejects.toThrow("One or more projects not found");

    chainable.where.mockResolvedValueOnce([]);
    await expect(
      createSkillForUser("user-1", {
        name: "bad-agent",
        displayName: "Bad Agent",
        description: "d",
        content: "c",
        agentIds: ["missing-agent"],
      }),
    ).rejects.toThrow("One or more agents not found");
  });
});

describe("updateSkillForUser", () => {
  it("returns null when nothing was updated", async () => {
    chainable.returning.mockResolvedValue([]);
    expect(
      await updateSkillForUser("user-1", "clean-code", { content: "x" }),
    ).toBeNull();
  });

  it("returns null when the skill is not visible to the user", async () => {
    limitQueue.rows = [[]];
    expect(
      await updateSkillForUser("user-1", "clean-code", { content: "x" }),
    ).toBeNull();
  });

  it("refuses a slug that another skill already holds", async () => {
    limitQueue.rows = [[row], [{ id: "other" }]];
    await expect(
      updateSkillForUser("user-1", "clean-code", { name: "other-name" }),
    ).rejects.toThrow('A skill with name "other-name" already exists.');
  });

  it("updates the body when content is supplied", async () => {
    const updated = await updateSkillForUser("user-1", "clean-code", {
      content: "New body",
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ content: "New body" }),
    );
    expect(updated?.id).toBe(row.id);
  });

  it("applies a slug rename after the uniqueness probe passes", async () => {
    limitQueue.rows = [[row], []];
    await updateSkillForUser("user-1", "clean-code", { name: "cleaner-code" });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: "cleaner-code" }),
    );
  });

  it("updates the display name when supplied", async () => {
    await updateSkillForUser("user-1", "clean-code", {
      displayName: "Renamed",
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: "Renamed" }),
    );
  });

  it("refuses updated body exceeding budget with SkillBundleBudgetError", async () => {
    limitQueue.rows = [[row]];
    await expect(
      updateSkillForUser("user-1", "clean-code", {
        content: "a".repeat(SKILL_BODY_MAX_BYTES + 1),
      }),
    ).rejects.toThrow(SkillBundleBudgetError);
  });

  it("refuses updated bundle exceeding budget with SkillBundleBudgetError", async () => {
    limitQueue.rows = [[row]];
    await expect(
      updateSkillForUser("user-1", "clean-code", {
        files: [{ path: "ref.md", content: "a".repeat(SKILL_BUNDLE_MAX_BYTES + 1) }],
      }),
    ).rejects.toThrow(SkillBundleBudgetError);
  });

  it("updates the description when supplied", async () => {
    await updateSkillForUser("user-1", "clean-code", {
      description: "New description",
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ description: "New description" }),
    );
  });

  it("omits the body from the update when content is not supplied", async () => {
    await updateSkillForUser("user-1", "clean-code", { description: "d" });
    const setArg = chainable.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(setArg)).not.toContain("content");
  });

  it("updates the enabled flag when supplied", async () => {
    await updateSkillForUser("user-1", "clean-code", { enabled: false });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });

  it("updates the bundled files when supplied", async () => {
    await updateSkillForUser("user-1", "clean-code", {
      files: [{ path: "a.md", content: "A" }],
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ files: [{ path: "a.md", content: "A" }] }),
    );
  });

  it("acquires a single FOR UPDATE row lock and passes tx to assertNameAvailable", async () => {
    limitQueue.rows = [[row], []];
    await updateSkillForUser("user-1", "clean-code", { name: "renamed-skill" });
    expect(chainable.for).toHaveBeenCalledTimes(1);
    expect(chainable.for).toHaveBeenCalledWith("update");
    expect(chainable.select).toHaveBeenCalledTimes(2);
  });

  it("updates projectIds and agentIds when supplied", async () => {
    chainable.where
      .mockResolvedValueOnce([{ id: "proj-1" }])
      .mockResolvedValueOnce([{ id: "agent-1" }])
      .mockReturnValue(chainable);
    limitQueue.rows = [[row]];
    await updateSkillForUser("user-1", "clean-code", {
      projectIds: ["proj-1"],
      agentIds: ["agent-1"],
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        projectIds: ["proj-1"],
        agentIds: ["agent-1"],
      }),
    );
  });
});

describe("deleteSkillsForUser", () => {
  it("unbinds references to deleted skills within the transaction", async () => {
    chainable.returning.mockResolvedValueOnce([{ id: row.id }]);
    expect(await deleteSkillsForUser("user-1", [row.id])).toEqual({ deletedCount: 1 });
    expect(chainable.update).toHaveBeenCalledTimes(4);
  });
  it("returns deletedCount 0 when concurrent delete removes rows or ids are empty", async () => {
    chainable.returning.mockResolvedValueOnce([]);
    expect(await deleteSkillsForUser("user-1", ["id-1"])).toEqual({
      deletedCount: 0,
    });
    expect(await deleteSkillsForUser("user-1", [])).toEqual({
      deletedCount: 0,
    });
  });
});

describe("writeSkillFileForUser", () => {
  it("executes inside a transaction with row locking", async () => {
    await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "SKILL.md",
      "New body",
    );
    expect(chainable.transaction).toHaveBeenCalled();
    expect(chainable.for).toHaveBeenCalledWith("update");
  });

  it("routes SKILL.md to the body column", async () => {
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "SKILL.md",
      "New body",
    );
    expect(result).toMatchObject({ path: "SKILL.md", target: "skill-md" });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ content: "New body" }),
    );
  });

  it("routes a reference path to the bundled files", async () => {
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "references/guide.md",
      "Body",
    );
    expect(result).toMatchObject({
      path: "references/guide.md",
      target: "bundled",
    });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [{ path: "references/guide.md", content: "Body" }],
      }),
    );
  });

  it("reports whether the path was created or updated", async () => {
    const created = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "a.md",
      "x",
    );
    expect(created).toMatchObject({ action: "created" });

    limitQueue.rows = [[{ ...row, files: [{ path: "a.md", content: "old" }] }]];
    const updated = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "a.md",
      "x",
    );
    expect(updated).toMatchObject({ action: "updated" });
  });

  it("refuses a traversal path and writes nothing", async () => {
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "../../.env",
      "x",
    );
    expect(result).toEqual({ error: expect.any(String) });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("refuses a case-only duplicate reference path", async () => {
    limitQueue.rows = [
      [{ ...row, files: [{ path: "references/Guide.md", content: "old" }] }],
    ];
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "references/guide.md",
      "new",
    );
    expect(result).toEqual({ error: expect.any(String) });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("refuses a bundle that is over budget and writes nothing", async () => {
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "references/big.md",
      "x".repeat(SKILL_BUNDLE_MAX_BYTES),
    );
    expect(result).toEqual({ error: expect.any(String) });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("refuses an oversized body and writes nothing", async () => {
    const result = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "SKILL.md",
      "x".repeat(300000),
    );
    expect(result).toEqual({ error: expect.any(String) });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("returns an error when the skill is not found", async () => {
    limitQueue.rows = [[]];
    expect(await writeSkillFileForUser("user-1", "missing", "a.md", "x")).toEqual(
      { error: expect.any(String) },
    );
  });

  it("rejects ancestor/descendant path collisions in both directions", async () => {
    limitQueue.rows = [
      [{ ...row, files: [{ path: "references/guide.md", content: "g" }] }],
    ];
    const fileOverFolder = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "references",
      "x",
    );
    expect(fileOverFolder).toEqual({ error: expect.stringContaining("conflicts") });
    expect(chainable.update).not.toHaveBeenCalled();

    limitQueue.rows = [
      [{ ...row, files: [{ path: "references", content: "r" }] }],
    ];
    const nestedUnderFile = await writeSkillFileForUser(
      "user-1",
      "clean-code",
      "references/guide.md",
      "x",
    );
    expect(nestedUnderFile).toEqual({ error: expect.stringContaining("conflicts") });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("rethrows unexpected non-budget errors during writeSkillFileForUser", async () => {
    limitQueue.rows = [[row]];
    chainable.returning.mockRejectedValueOnce(new Error("DB write failure"));
    await expect(
      writeSkillFileForUser("user-1", "clean-code", "a.md", "ok"),
    ).rejects.toThrow("DB write failure");
  });

  it("refuses whitespace-only SKILL.md content", async () => {
    limitQueue.rows = [[row]];
    const res = await writeSkillFileForUser("user-1", "clean-code", "SKILL.md", "   ");
    expect(res).toEqual({ error: "SKILL.md content cannot be empty." });
    expect(chainable.update).not.toHaveBeenCalled();
  });
});

describe("readSkillFileForUser", () => {
  it("returns the body for SKILL.md", async () => {
    expect(
      await readSkillFileForUser("user-1", "clean-code", "SKILL.md"),
    ).toMatchObject({ target: "skill-md", content: "Use descriptive names." });
  });

  it("returns a bundled file by path", async () => {
    limitQueue.rows = [[{ ...row, files: [{ path: "a.md", content: "A" }] }]];
    expect(await readSkillFileForUser("user-1", "clean-code", "a.md")).toMatchObject(
      { content: "A", target: "bundled" },
    );
  });

  it("returns null for a path that does not exist", async () => {
    expect(
      await readSkillFileForUser("user-1", "clean-code", "missing.md"),
    ).toBeNull();
  });

  it("returns null for an invalid path without touching the database", async () => {
    expect(
      await readSkillFileForUser("user-1", "clean-code", "../escape.md"),
    ).toBeNull();
  });

  it("returns null when the skill is not found", async () => {
    limitQueue.rows = [[]];
    expect(await readSkillFileForUser("user-1", "missing", "a.md")).toBeNull();
  });

  it("reports UTF-8 byte length rather than UTF-16 code unit length", async () => {
    limitQueue.rows = [
      [
        {
          ...row,
          content: "😀",
          files: [{ path: "emoji.md", content: "😀" }],
        },
      ],
    ];
    const bodyRes = await readSkillFileForUser("user-1", "clean-code", "SKILL.md");
    expect(bodyRes?.bytes).toBe(4);

    limitQueue.rows = [
      [
        {
          ...row,
          content: "😀",
          files: [{ path: "emoji.md", content: "😀" }],
        },
      ],
    ];
    const fileRes = await readSkillFileForUser("user-1", "clean-code", "emoji.md");
    expect(fileRes?.bytes).toBe(4);
  });
});

describe("deleteSkillFileForUser", () => {
  it("executes inside a transaction with row locking", async () => {
    limitQueue.rows = [[{ ...row, files: [{ path: "a.md", content: "A" }] }]];
    await deleteSkillFileForUser("user-1", "clean-code", "a.md");
    expect(chainable.transaction).toHaveBeenCalled();
    expect(chainable.for).toHaveBeenCalledWith("update");
  });

  it("refuses to delete SKILL.md", async () => {
    const res = await deleteSkillFileForUser("user-1", "clean-code", "SKILL.md");
    expect(res).toEqual({ error: expect.stringContaining("manage_skill") });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("removes a bundled file and returns the new path", async () => {
    limitQueue.rows = [[{ ...row, files: [{ path: "a.md", content: "A" }] }]];
    expect(
      await deleteSkillFileForUser("user-1", "clean-code", "a.md"),
    ).toMatchObject({ path: "a.md" });
  });

  it("returns an error when the bundled file does not exist", async () => {
    expect(
      await deleteSkillFileForUser("user-1", "clean-code", "missing.md"),
    ).toEqual({ error: expect.any(String) });
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("returns an error when the skill is not found", async () => {
    limitQueue.rows = [[]];
    expect(
      await deleteSkillFileForUser("user-1", "missing", "a.md"),
    ).toEqual({ error: expect.any(String) });
  });

  it("refuses an invalid path without touching the database", async () => {
    expect(
      await deleteSkillFileForUser("user-1", "clean-code", "../escape.md"),
    ).toEqual({ error: expect.any(String) });
  });
});
