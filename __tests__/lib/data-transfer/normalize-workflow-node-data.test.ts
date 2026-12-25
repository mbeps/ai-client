import { describe, expect, it } from "vitest";
import { normalizeWorkflowNodeData } from "@/lib/data-transfer/normalize-workflow-node-data";
import { remapToolIds } from "@/lib/data-transfer/import-helpers";
import type { ImportContext } from "@/types/lib/data-transfer/import-entities";

function makeCtx(): ImportContext {
  return {
    tx: {} as ImportContext["tx"],
    userId: "user-1",
    strategy: "skip",
    counts: {} as ImportContext["counts"],
    warnings: [],
    strippedKbRefs: 0,
    orphanedAttachmentKeys: [],
    owned: {
      kbIds: new Set(["kb-owned"]),
      projectIds: new Set(),
      agentIds: new Set(["agent-owned"]),
      skillIds: new Set(["skill-owned"]),
      promptIds: new Set(),
      mcpServerIds: new Set(["mcp-owned"]),
    },
    maps: {
      projectIdMap: new Map(),
      agentIdMap: new Map([["agent-old", "agent-new"]]),
      skillIdMap: new Map([["skill-old", "skill-new"]]),
      promptIdMap: new Map(),
      chatIdMap: new Map(),
      mcpServerIdMap: new Map([["mcp-old", "mcp-new"]]),
      modelKeyToId: new Map([["OpenAI::gpt-4o", "model-row-1"]]),
    },
  };
}

describe("remapToolIds", () => {
  it("remaps owned/mapped MCP server prefixes, preserves internal/system, and strips unowned", () => {
    const out = remapToolIds(
      [
        "mcp-old:tool:read",
        "mcp-owned:tool:write",
        "mcp-foreign:tool:secret",
        "internal:tool:manage_artifact",
        "system:tool:search_knowledge_base",
        "bare_tool",
        "mcp-old:tool:read",
      ],
      new Map([["mcp-old", "mcp-new"]]),
      new Set(["mcp-owned"]),
    );

    expect(out).toEqual([
      "mcp-new:tool:read",
      "mcp-owned:tool:write",
      "internal:tool:manage_artifact",
      "system:tool:search_knowledge_base",
      "bare_tool",
    ]);
    expect(remapToolIds(undefined, new Map(), new Set())).toEqual([]);
  });
});

describe("normalizeWorkflowNodeData", () => {
  it("normalizes ai_step refs, strips modelRef, and preserves built-in agents", () => {
    const ctx = makeCtx();
    const out = normalizeWorkflowNodeData(
      {
        kind: "ai_step",
        variableName: "s1",
        prompt: "Do work",
        agentId: "agent-old",
        modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
        skillIds: ["skill-old", "skill-owned", "skill-foreign"],
        subagentIds: ["agent-old", "builtin:researcher", "agent-foreign"],
        knowledgeBaseIds: ["kb-owned", "kb-foreign"],
        mcpServerIds: ["mcp-old", "mcp-owned", "mcp-foreign"],
        toolIds: [
          "mcp-old:tool:search",
          "mcp-foreign:tool:bad",
          "internal:tool:manage_artifact",
        ],
        requiresReview: false,
      },
      ctx,
      new Set(["agent-owned", "builtin:researcher"]),
      "step 1",
    );

    expect(out).toEqual({
      kind: "ai_step",
      variableName: "s1",
      prompt: "Do work",
      agentId: "agent-new",
      modelId: "model-row-1",
      skillIds: ["skill-new", "skill-owned"],
      subagentIds: ["agent-new", "builtin:researcher"],
      knowledgeBaseIds: ["kb-owned"],
      mcpServerIds: ["mcp-new", "mcp-owned"],
      toolIds: ["mcp-new:tool:search", "internal:tool:manage_artifact"],
      requiresReview: false,
    });
    expect(ctx.strippedKbRefs).toBe(1);
    expect("modelRef" in out).toBe(false);

    const builtIn = normalizeWorkflowNodeData(
      {
        kind: "ai_step",
        variableName: "s2",
        prompt: "Built in",
        agentId: "builtin:planner",
        modelRef: null,
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      ctx,
      new Set(["builtin:planner"]),
      "step 2",
    );
    expect(builtIn.kind === "ai_step" && builtIn.agentId).toBe(
      "builtin:planner",
    );
    expect(builtIn.kind === "ai_step" && builtIn.modelId).toBeUndefined();

    const ownedAgent = normalizeWorkflowNodeData(
      {
        kind: "ai_step",
        variableName: "s3",
        prompt: "Owned",
        agentId: "agent-owned",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      ctx,
      new Set(),
      "step 3",
    );
    expect(ownedAgent.kind === "ai_step" && ownedAgent.agentId).toBe(
      "agent-owned",
    );

    const foreignAgent = normalizeWorkflowNodeData(
      {
        kind: "ai_step",
        variableName: "s4",
        prompt: "Foreign",
        agentId: "agent-foreign",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      ctx,
      new Set(),
      "step 4",
    );
    expect(foreignAgent.kind === "ai_step" && foreignAgent.agentId).toBeUndefined();

    const noAgent = normalizeWorkflowNodeData(
      {
        kind: "ai_step",
        variableName: "s5",
        prompt: "No agent",
        modelId: "stale-model-uuid",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
      ctx,
      new Set(),
      "step 5",
    );
    expect(noAgent.kind === "ai_step" && noAgent.agentId).toBeUndefined();
    expect(noAgent.kind === "ai_step" && noAgent.modelId).toBeUndefined();
  });

  it("resolves modelRef on if_condition and filter nodes and leaves non-model nodes untouched", () => {
    const ctx = makeCtx();
    const cond = normalizeWorkflowNodeData(
      {
        kind: "if_condition",
        variableName: "c1",
        evaluationMode: "llm",
        logic: "and",
        rules: [],
        modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
      },
      ctx,
      new Set(),
      "cond 1",
    );
    expect(cond.kind === "if_condition" && cond.modelId).toBe("model-row-1");
    expect("modelRef" in cond).toBe(false);

    const filter = normalizeWorkflowNodeData(
      {
        kind: "filter",
        variableName: "f1",
        itemsTemplate: "{{items}}",
        evaluationMode: "llm",
        logic: "and",
        rules: [],
        modelRef: { providerName: "Missing", modelId: "none" },
      },
      ctx,
      new Set(),
      "filter 1",
    );
    expect(filter.kind === "filter" && filter.modelId).toBeUndefined();
    expect(ctx.warnings).toHaveLength(1);

    const trigger = normalizeWorkflowNodeData(
      { kind: "manual_trigger", variableName: "start" },
      ctx,
      new Set(),
      "start",
    );
    expect(trigger).toEqual({ kind: "manual_trigger", variableName: "start" });
  });
});
