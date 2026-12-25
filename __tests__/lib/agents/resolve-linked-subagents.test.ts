import { beforeEach, describe, expect, it, vi } from "vitest";

const { selectMock, fromMock, whereMock } = vi.hoisted(() => ({
  selectMock: vi.fn(),
  fromMock: vi.fn(),
  whereMock: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: selectMock,
  },
}));
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: vi.fn(() => true),
}));

import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import {
  mapAgentRowToEntity,
  resolveLinkedSubagents,
} from "@/lib/agents/resolve-linked-subagents";
import type { AgentRow } from "@/types/agent/agent-row";

describe("resolveLinkedSubagents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectMock.mockReturnValue({ from: fromMock });
    fromMock.mockReturnValue({ where: whereMock });
  });

  it("returns empty array without querying DB when targetIds is empty", async () => {
    const result = await resolveLinkedSubagents("user-1", []);
    expect(result).toEqual([]);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("deduplicates repeated IDs in targetIds", async () => {
    whereMock.mockResolvedValueOnce([
      {
        id: "agent-1",
        userId: "user-1",
        name: "Leaf",
        description: null,
        prompt: null,
        subagentPrompt: null,
        modelId: null,
        knowledgebaseIds: [],
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: DEFAULT_AGENT_GUARDRAILS,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);

    const result = await resolveLinkedSubagents("user-1", [
      "builtin:researcher",
      "agent-1",
      "builtin:researcher",
      "agent-1",
    ]);

    expect(result.map((a) => a.id)).toEqual(["builtin:researcher", "agent-1"]);
  });

  it("resolves built-in agents without querying DB", async () => {
    const result = await resolveLinkedSubagents("user-1", [
      "builtin:researcher",
      "builtin:planner",
    ]);
    expect(result.map((a) => a.id)).toEqual([
      "builtin:researcher",
      "builtin:planner",
    ]);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("maps custom agent rows with null/undefined optional fields and preserves order", async () => {
    whereMock.mockResolvedValueOnce([
      {
        id: "agent-1",
        userId: "user-1",
        name: "Minimal Agent",
        description: null,
        prompt: null,
        subagentPrompt: null,
        modelId: null,
        knowledgebaseIds: undefined,
        tools: null,
        skillMode: undefined,
        skillIds: undefined,
        promptMode: undefined,
        promptIds: undefined,
        subagentIds: undefined,
        guardrails: undefined,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);

    const result = await resolveLinkedSubagents("user-1", [
      "builtin:worker",
      "agent-1",
      "missing-id",
    ]);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("builtin:worker");
    expect(result[1]).toMatchObject({
      id: "agent-1",
      name: "Minimal Agent",
      description: "",
      prompt: "",
      subagentPrompt: "",
      modelId: null,
      knowledgebaseIds: [],
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      subagentIds: [],
      guardrails: DEFAULT_AGENT_GUARDRAILS,
      isBuiltIn: false,
      isOrchestrator: false,
    });
  });

  it("filters out unlinkable built-in agents and orchestrator custom agents unless allowUnlinkable is true", async () => {
    const orchestratorRow = {
      id: "orch-1",
      userId: "user-1",
      name: "Orchestrator",
      description: null,
      prompt: null,
      subagentPrompt: null,
      modelId: null,
      knowledgebaseIds: [],
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      subagentIds: ["builtin:researcher"],
      guardrails: DEFAULT_AGENT_GUARDRAILS,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    };

    whereMock.mockResolvedValueOnce([orchestratorRow]);
    const filtered = await resolveLinkedSubagents("user-1", [
      "builtin:kb-reader",
      "builtin:researcher",
      "orch-1",
    ]);
    expect(filtered.map((a) => a.id)).toEqual(["builtin:researcher"]);

    whereMock.mockResolvedValueOnce([orchestratorRow]);
    const allowed = await resolveLinkedSubagents(
      "user-1",
      ["builtin:kb-reader", "builtin:researcher", "orch-1"],
      { allowUnlinkable: true },
    );
    expect(allowed.map((a) => a.id)).toEqual([
      "builtin:kb-reader",
      "builtin:researcher",
      "orch-1",
    ]);
  });

  it("mapAgentRowToEntity maps populated and nullable fields accurately", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const populated: AgentRow = {
      id: "agent-full",
      userId: "user-1",
      name: "Full Agent",
      description: "Desc",
      prompt: "Sys",
      subagentPrompt: "Sub",
      modelId: "gpt-4o",
      reasoningEffort: "high",
      knowledgebaseIds: ["kb-1"],
      tools: ["internal:tool:search"],
      skillMode: "specific",
      skillIds: ["sk-1"],
      promptMode: "none",
      promptIds: ["p-1"],
      subagentIds: ["builtin:researcher"],
      guardrails: DEFAULT_AGENT_GUARDRAILS,
      createdAt: now,
      updatedAt: now,
    };

    expect(mapAgentRowToEntity(populated)).toMatchObject({
      id: "agent-full",
      description: "Desc",
      prompt: "Sys",
      subagentPrompt: "Sub",
      modelId: "gpt-4o",
      reasoningEffort: "high",
      knowledgebaseIds: ["kb-1"],
      tools: ["internal:tool:search"],
      skillMode: "specific",
      skillIds: ["sk-1"],
      promptMode: "none",
      promptIds: ["p-1"],
      subagentIds: ["builtin:researcher"],
      isBuiltIn: false,
      isOrchestrator: true,
    });
  });
});
