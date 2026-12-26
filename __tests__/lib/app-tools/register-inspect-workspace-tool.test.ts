import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockListWorkspaceResourceItems, mockGetWorkspaceResource } = vi.hoisted(() => ({
  mockListWorkspaceResourceItems: vi.fn(),
  mockGetWorkspaceResource: vi.fn(),
}));

vi.mock("@/lib/app-tools/inspect-workspace-list", () => ({
  listWorkspaceResourceItems: (...args: unknown[]) =>
    mockListWorkspaceResourceItems(...args),
}));

vi.mock("@/lib/app-tools/inspect-workspace-queries", () => ({
  INSPECTABLE_RESOURCES: [
    "skills",
    "projects",
    "agents",
    "prompts",
    "workflows",
    "memories",
    "models",
    "knowledgebases",
    "connectors",
  ],
  getWorkspaceResource: (...args: unknown[]) =>
    mockGetWorkspaceResource(...args),
}));

import { registerInspectWorkspaceTool } from "@/lib/app-tools/register-inspect-workspace-tool";

describe("registerInspectWorkspaceTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers inspect_workspace with deferLoading: true by default and allows overriding", () => {
    const deferred = registerInspectWorkspaceTool("user-1");
    expect(
      (deferred.inspect_workspace as { deferLoading?: boolean }).deferLoading,
    ).toBe(true);

    const immediate = registerInspectWorkspaceTool("user-1", {
      deferLoading: false,
    });
    expect(
      (immediate.inspect_workspace as { deferLoading?: boolean }).deferLoading,
    ).toBe(false);
  });

  it("executes list and get actions and returns structured not-found error", async () => {
    const { inspect_workspace } = registerInspectWorkspaceTool("user-1");

    mockListWorkspaceResourceItems.mockResolvedValueOnce([{ id: "p1", name: "P1" }]);
    const listRes = await inspect_workspace.execute!(
      { action: "list", resource: "projects", limit: 10 },
      { toolCallId: "tc-1", messages: [] },
    );
    expect(listRes).toEqual({
      success: true,
      action: "list",
      resource: "projects",
      items: [{ id: "p1", name: "P1" }],
      count: 1,
    });

    mockGetWorkspaceResource.mockResolvedValueOnce({ id: "p1", name: "P1" });
    const getRes = await inspect_workspace.execute!(
      { action: "get", resource: "projects", identifier: "p1" },
      { toolCallId: "tc-2", messages: [] },
    );
    expect(getRes).toEqual({
      success: true,
      action: "get",
      resource: "projects",
      item: { id: "p1", name: "P1" },
    });

    mockGetWorkspaceResource.mockResolvedValueOnce(null);
    const missingRes = await inspect_workspace.execute!(
      { action: "get", resource: "projects", identifier: "missing" },
      { toolCallId: "tc-3", messages: [] },
    );
    expect(missingRes).toEqual({
      success: false,
      error: 'projects "missing" not found.',
    });
  });

  it("catches unexpected errors in execute and caps toModelOutput (8k non-skill, 64k skill)", async () => {
    const { inspect_workspace } = registerInspectWorkspaceTool("user-1");

    mockListWorkspaceResourceItems.mockRejectedValueOnce(new Error("DB down"));
    const errRes = await inspect_workspace.execute!(
      { action: "list", resource: "projects" },
      { toolCallId: "tc-err", messages: [] },
    );
    expect(errRes).toEqual({
      success: false,
      error: "Failed to inspect workspace resource.",
    });

    const smallOutput = {
      success: true,
      action: "get",
      resource: "projects",
      item: { id: "p1", name: "Small" },
    };
    expect(
      inspect_workspace.toModelOutput!({
        toolCallId: "tc-small",
        input: { action: "get", resource: "projects", identifier: "p1" },
        output: smallOutput,
      }),
    ).toEqual({ type: "json", value: smallOutput });

    const largeNonSkill = {
      success: true,
      action: "get",
      resource: "projects",
      item: { id: "p1", globalPrompt: "x".repeat(10_000) },
    };
    const truncatedNonSkill = inspect_workspace.toModelOutput!({
      toolCallId: "tc-large",
      input: { action: "get", resource: "projects", identifier: "p1" },
      output: largeNonSkill,
    }) as { type: string; value: string };
    expect(truncatedNonSkill.type).toBe("text");
    expect(truncatedNonSkill.value.length).toBeLessThanOrEqual(8_000);
    expect(truncatedNonSkill.value).toContain("exceeded 8,000 characters");

    const mediumSkill = {
      success: true,
      action: "get",
      resource: "skills",
      item: { id: "s1", name: "big-skill", content: "y".repeat(20_000) },
    };
    expect(
      inspect_workspace.toModelOutput!({
        toolCallId: "tc-skill-ok",
        input: { action: "get", resource: "skills", identifier: "big-skill" },
        output: mediumSkill,
      }),
    ).toEqual({ type: "json", value: mediumSkill });

    const hugeSkill = {
      success: true,
      action: "get",
      resource: "skills",
      item: { id: "s1", name: "huge-skill", content: "z".repeat(70_000) },
    };
    const truncatedSkill = inspect_workspace.toModelOutput!({
      toolCallId: "tc-skill-big",
      input: { action: "get", resource: "skills", identifier: "huge-skill" },
      output: hugeSkill,
    }) as { type: string; value: string };
    expect(truncatedSkill.type).toBe("text");
    expect(truncatedSkill.value.length).toBeLessThanOrEqual(64_000);
    expect(truncatedSkill.value).toContain("filePath");

    const hugeSkillNoName = {
      success: true,
      action: "get",
      resource: "skills",
      item: { content: "z".repeat(70_000) },
    };
    const truncatedNoName = inspect_workspace.toModelOutput!({
      toolCallId: "tc-skill-noname",
      input: { action: "get", resource: "skills", identifier: "unknown" },
      output: hugeSkillNoName,
    }) as { type: string; value: string };
    expect(truncatedNoName.value).toContain("<skill-name>");

    expect(
      inspect_workspace.toModelOutput!({
        toolCallId: "tc-null",
        input: { action: "list", resource: "projects" },
        output: null,
      }),
    ).toEqual({ type: "json", value: null });

    expect(
      inspect_workspace.inputSchema.safeParse({
        action: "get",
        resource: "projects",
      }).success,
    ).toBe(false);
    expect(
      inspect_workspace.toModelOutput!({
        toolCallId: "tc-null",
        input: { action: "list", resource: "projects" },
        output: null,
      }),
    ).toEqual({ type: "json", value: null });

    expect(
      inspect_workspace.inputSchema.safeParse({
        action: "list",
        resource: "projects",
      }).success,
    ).toBe(true);
  });
});
