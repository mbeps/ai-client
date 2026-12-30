import { beforeEach, describe, expect, it, vi } from "vitest";

const mockResolveProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: mockResolveProvider,
}));

import {
  createSubagentModelResolver,
  filterToolsForAgent,
  hasNonEmptyTextPart,
} from "@/lib/subagents/subagent-dispatch-helpers";

describe("filterToolsForAgent", () => {
  it("uses mapped raw names instead of a matching allocated name", () => {
    const tool = { description: "search" } as any;
    const tools = { search: tool };
    expect(
      filterToolsForAgent(tools, ["srv:tool:search"], undefined, {
        toolRawNameMap: { search: "different" },
        toolServerIdMap: { search: "srv" },
      }),
    ).toEqual({});
    expect(
      filterToolsForAgent(tools, ["srv:tool:search"], undefined, {
        toolRawNameMap: { search: "search" },
        toolServerIdMap: { search: "srv" },
      }),
    ).toEqual(tools);
  });
});

describe("hasNonEmptyTextPart", () => {
  it("returns false for null or non-object chunks", () => {
    expect(hasNonEmptyTextPart(null)).toBe(false);
    expect(hasNonEmptyTextPart("text")).toBe(false);
  });
});

describe("createSubagentModelResolver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves model and forwards optional reasoningEffort", async () => {
    const mockChat = vi.fn((id: string) => ({ modelId: id }));
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "o3-mini",
      sdkProvider: { chat: mockChat },
    });

    const resolver = createSubagentModelResolver("user-1");
    const model = await resolver("o3-mini", "high");

    expect(mockResolveProvider).toHaveBeenCalledWith("user-1", "o3-mini", "high");
    expect(mockChat).toHaveBeenCalledWith("o3-mini");
    expect(model).toEqual({ modelId: "o3-mini" });
  });

  it("passes undefined reasoningEffort when null and returns undefined on error", async () => {
    const mockChat = vi.fn((id: string) => ({ modelId: id }));
    mockResolveProvider
      .mockResolvedValueOnce({
        modelId: "gpt-4o",
        sdkProvider: { chat: mockChat },
      })
      .mockRejectedValueOnce(new Error("Missing provider"));

    const resolver = createSubagentModelResolver("user-1");
    const okModel = await resolver("gpt-4o", null);
    expect(mockResolveProvider).toHaveBeenCalledWith("user-1", "gpt-4o", undefined);
    expect(okModel).toEqual({ modelId: "gpt-4o" });

    const failedModel = await resolver("missing-model");
    expect(failedModel).toBeUndefined();
  });
});
