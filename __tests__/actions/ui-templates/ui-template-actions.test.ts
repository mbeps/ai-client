import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireSession,
  mockSelect,
  mockInsert,
  mockUpdate,
  mockDelete,
} = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
  },
}));

import {
  createUiTemplate,
  deleteUiTemplate,
  getUiTemplateById,
  getUiTemplateByName,
  listRecentUiSpecs,
  listUiTemplates,
  updateUiTemplate,
} from "@/actions/ui-templates/ui-template-actions";

const VALID_SPEC = JSON.stringify({
  root: "card",
  elements: { card: { type: "Card", props: { title: "Hi" } } },
});

const SAMPLE_ROW = {
  id: "tpl-1",
  userId: "user-1",
  name: "email-draft",
  description: "Draft email",
  spec: VALID_SPEC,
  defaultState: { to: "" },
  enabled: true,
  lastUsedAt: new Date("2026-01-01T00:00:00.000Z"),
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("ui-template-actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("listUiTemplates returns serialized templates ordered by name", async () => {
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue([
            SAMPLE_ROW,
            { ...SAMPLE_ROW, id: "tpl-2", lastUsedAt: null, defaultState: null },
          ]),
        }),
      }),
    });

    const result = await listUiTemplates();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(2);
      expect(result.value[0].lastUsedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(result.value[1].lastUsedAt).toBeNull();
      expect(result.value[1].defaultState).toEqual({});
    }
  });

  it("getUiTemplateById handles blank, missing, and found templates", async () => {
    expect(await getUiTemplateById("   ")).toEqual({ ok: true, value: null });

    const limitMock = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([SAMPLE_ROW]);
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: limitMock }),
      }),
    });

    expect(await getUiTemplateById("missing")).toEqual({
      ok: true,
      value: null,
    });
    const found = await getUiTemplateById(" tpl-1 ");
    expect(found.ok).toBe(true);
    if (found.ok) {
      expect(found.value?.id).toBe("tpl-1");
    }
  });

  it("getUiTemplateByName handles blank, missing, and found templates", async () => {
    expect(await getUiTemplateByName("   ")).toEqual({ ok: true, value: null });

    const limitMock = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([SAMPLE_ROW]);
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: limitMock }),
      }),
    });

    expect(await getUiTemplateByName("missing")).toEqual({
      ok: true,
      value: null,
    });
    const found = await getUiTemplateByName("Email-Draft");
    expect(found.ok).toBe(true);
    if (found.ok) {
      expect(found.value?.name).toBe("email-draft");
    }
  });

  it("createUiTemplate validates input, rejects $use specs, handles conflicts, and inserts", async () => {
    const badInput = await createUiTemplate({
      name: "BAD",
      description: "Desc",
      spec: VALID_SPEC,
      defaultState: {},
      enabled: true,
    });
    expect(badInput.ok).toBe(false);

    const refSpec = await createUiTemplate({
      name: "nested",
      description: "Desc",
      spec: '{"$use":"email-draft"}',
      defaultState: {},
      enabled: true,
    });
    expect(refSpec.ok).toBe(false);

    const invalidSpec = await createUiTemplate({
      name: "invalid-spec",
      description: "Desc",
      spec: '{"root":"missing","elements":{"a":{"type":"Card","props":{}}}}',
      defaultState: {},
      enabled: true,
    });
    expect(invalidSpec.ok).toBe(false);

    mockInsert.mockReturnValueOnce({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([SAMPLE_ROW]),
      }),
    });
    const created = await createUiTemplate({
      name: "email-draft",
      description: "Draft email",
      spec: VALID_SPEC,
      defaultState: { to: "" },
      enabled: true,
    });
    expect(created.ok).toBe(true);

    mockInsert.mockReturnValueOnce({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockRejectedValue({ code: "23505" }),
      }),
    });
    const conflict = await createUiTemplate({
      name: "email-draft",
      description: "Draft email",
      spec: VALID_SPEC,
      defaultState: {},
      enabled: true,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.error.code).toBe("CONFLICT");
    }

    mockInsert.mockReturnValueOnce({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockRejectedValue(new Error("DB boom")),
      }),
    });
    const internalErr = await createUiTemplate({
      name: "email-draft",
      description: "Draft email",
      spec: VALID_SPEC,
      defaultState: {},
      enabled: true,
    });
    expect(internalErr.ok).toBe(false);
    if (!internalErr.ok) {
      expect(internalErr.error.code).toBe("INTERNAL");
    }
  });

  it("updateUiTemplate validates, rejects missing/conflict/$use, and updates cleanly", async () => {
    const bad = await updateUiTemplate("tpl-1", { name: "INVALID!" });
    expect(bad.ok).toBe(false);

    const badSpec = await updateUiTemplate("tpl-1", {
      spec: '{"$use":"other"}',
    });
    expect(badSpec.ok).toBe(false);

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    const notFound = await updateUiTemplate("missing", { description: "New" });
    expect(notFound.ok).toBe(false);

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([SAMPLE_ROW]),
        }),
      }),
    });
    const updated = await updateUiTemplate("tpl-1", {
      name: "email-draft",
      description: "Updated",
      defaultState: { to: "" },
      enabled: false,
      spec: VALID_SPEC,
    });
    expect(updated.ok).toBe(true);

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue({ cause: { code: "23505" } }),
        }),
      }),
    });
    const conflict = await updateUiTemplate("tpl-1", { name: "dup" });
    expect(conflict.ok).toBe(false);

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(new Error("boom")),
        }),
      }),
    });
    const updateInternalErr = await updateUiTemplate("tpl-1", {
      name: "dup",
    });
    expect(updateInternalErr.ok).toBe(false);
    if (!updateInternalErr.ok) {
      expect(updateInternalErr.error.code).toBe("INTERNAL");
    }

    mockInsert.mockReturnValueOnce({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockRejectedValue("non-object error"),
      }),
    });
    const nonObjErr = await createUiTemplate({
      name: "email-draft",
      description: "Draft email",
      spec: VALID_SPEC,
      defaultState: {},
      enabled: true,
    });
    expect(nonObjErr.ok).toBe(false);
    if (!nonObjErr.ok) {
      expect(nonObjErr.error.code).toBe("INTERNAL");
    }
  });

  it("deleteUiTemplate returns NOT_FOUND when unowned and deletes owned rows", async () => {
    mockDelete.mockReturnValueOnce({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([]),
      }),
    });
    expect((await deleteUiTemplate("missing")).ok).toBe(false);

    mockDelete.mockReturnValueOnce({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: "tpl-1" }]),
      }),
    });
    expect(await deleteUiTemplate("tpl-1")).toEqual({
      ok: true,
      value: { id: "tpl-1" },
    });
  });

  it("listRecentUiSpecs extracts valid non-$use fences and deduplicates by hash", async () => {
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  chatId: "chat-1",
                  content: [
                    "Here is a draft:",
                    "```spec",
                    VALID_SPEC,
                    "```",
                    "```spec",
                    VALID_SPEC,
                    "```",
                    "```ui",
                    '{"$use":"email-draft"}',
                    "```",
                    "```spec",
                    "{broken",
                    "```",
                    "```ts",
                    "const x = 1;",
                    "```",
                  ].join("\n"),
                  createdAt: new Date("2026-01-01T00:00:00.000Z"),
                },
              ]),
            }),
          }),
        }),
      }),
    });

    const result = await listRecentUiSpecs();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0].chatId).toBe("chat-1");
    }
  });
});
