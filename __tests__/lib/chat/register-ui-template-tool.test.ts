import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS } from "@/config/ui-templates";

const { mockSelect, mockUpdate } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockUpdate: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    update: mockUpdate,
  },
}));

import { registerUiTemplateTool } from "@/lib/chat/register-ui-template-tool";

describe("registerUiTemplateTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("ignore update error")),
      }),
    });
  });

  it("returns error output when template is missing", async () => {
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    });

    const { load_ui_template } = registerUiTemplateTool("user-1");
    const output = await load_ui_template.execute!(
      { name: "missing" },
      { toolCallId: "tc-1", messages: [] },
    );
    expect(output).toEqual({ error: 'UI template "missing" not found.' });
    expect(load_ui_template.toModelOutput!({ output } as never)).toEqual({
      type: "text",
      value: 'UI template "missing" not found.',
    });
  });

  it("returns full template JSON and truncates oversized specs in toModelOutput", async () => {
    const shortSpec = '{"root":"a","elements":{"a":{"type":"Card","props":{}}}}';
    const longSpec = "x".repeat(MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS + 500);

    const limitMock = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: "tpl-1",
          name: "email-draft",
          description: "Email",
          defaultState: null,
          spec: shortSpec,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "tpl-2",
          name: "huge",
          description: "Huge",
          defaultState: { a: "" },
          spec: longSpec,
        },
      ]);

    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: limitMock }),
      }),
    });

    const { load_ui_template } = registerUiTemplateTool("user-1");
    const shortOut = await load_ui_template.execute!(
      { name: " Email-Draft " },
      { toolCallId: "tc-1", messages: [] },
    );
    expect(load_ui_template.toModelOutput!({ output: shortOut } as never)).toEqual({
      type: "json",
      value: {
        name: "email-draft",
        description: "Email",
        defaultState: {},
        spec: shortSpec,
      },
    });

    const longOut = await load_ui_template.execute!(
      { name: "huge" },
      { toolCallId: "tc-2", messages: [] },
    );
    const truncated = load_ui_template.toModelOutput!({
      output: longOut,
    } as never) as { type: string; value: { spec: string } };
    expect(truncated.type).toBe("json");
    expect(truncated.value.spec.length).toBeLessThanOrEqual(
      MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS,
    );
    expect(truncated.value.spec).toContain("[Truncated:");
  });
});
