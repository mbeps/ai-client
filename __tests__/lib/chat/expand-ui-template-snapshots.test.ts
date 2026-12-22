import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashUiSpecFence } from "@/lib/generative-ui/template-utils";

const { mockSelect, mockUpdate, mockLog } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockUpdate: vi.fn(),
  mockLog: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    update: mockUpdate,
  },
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

import { expandUiTemplateSnapshots } from "@/lib/chat/expand-ui-template-snapshots";

const VALID_SPEC = JSON.stringify({
  root: "card",
  elements: { card: { type: "Card", props: { title: "Draft" } } },
});

describe("expandUiTemplateSnapshots", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });
  });

  it("returns undefined when content has no $use fences", async () => {
    expect(await expandUiTemplateSnapshots("u1", "plain prose")).toBeUndefined();
    expect(
      await expandUiTemplateSnapshots(
        "u1",
        "mention $use in prose\n```ts\nconst a = 1;\n```\n```spec\n{\"root\":\"x\"}\n```\n```spec\n{\"$use\":\"open\"",
      ),
    ).toBeUndefined();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("returns undefined when no matching templates are found in DB", async () => {
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    });
    const content = '```spec\n{"$use":"missing"}\n```';
    expect(await expandUiTemplateSnapshots("u1", content)).toBeUndefined();
  });

  it("expands matched refs, skips missing or recursive templates, and bumps lastUsedAt", async () => {
    const validRef = '{"$use":"email-draft","state":{"to":"a@b.com"}}';
    const content = [
      "```spec",
      validRef,
      "```",
      "```ui",
      '{"$use":"missing"}',
      "```",
      "```spec",
      '{"$use":"bad-tpl"}',
      "```",
    ].join("\n");

    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: "tpl-1",
            name: "email-draft",
            spec: VALID_SPEC,
            defaultState: { to: "", subject: "" },
          },
          {
            id: "tpl-bad",
            name: "bad-tpl",
            spec: '{"$use":"other"}',
            defaultState: null,
          },
        ]),
      }),
    });

    const snapshots = await expandUiTemplateSnapshots("u1", content);
    expect(snapshots).toBeDefined();
    const expectedKey = hashUiSpecFence(validRef);
    expect(Object.keys(snapshots!)).toEqual([expectedKey]);
    expect(JSON.parse(snapshots![expectedKey]).state).toEqual({
      to: "a@b.com",
      subject: "",
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockLog.warn).toHaveBeenCalledTimes(1);
  });

  it("swallows lastUsedAt update failures and returns snapshots", async () => {
    const validRef = '{"$use":"email-draft"}';
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: "tpl-1",
            name: "email-draft",
            spec: VALID_SPEC,
            defaultState: {},
          },
        ]),
      }),
    });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("update fail")),
      }),
    });

    const snapshots = await expandUiTemplateSnapshots(
      "u1",
      `\`\`\`spec\n${validRef}\n\`\`\``,
    );
    expect(snapshots).toBeDefined();
  });

  it("returns undefined when all matched templates fail to expand", async () => {
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: "tpl-bad",
            name: "bad-tpl",
            spec: '{"$use":"other"}',
            defaultState: {},
          },
        ]),
      }),
    });
    const res = await expandUiTemplateSnapshots(
      "u1",
      '```spec\n{"$use":"bad-tpl"}\n```',
    );
    expect(res).toBeUndefined();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
