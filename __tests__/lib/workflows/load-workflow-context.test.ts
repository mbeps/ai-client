import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadWorkflowContext } from "@/lib/workflows/load-workflow-context";

const mockSelect = vi.fn();
const mockResolveProvider = vi.fn();
const mockResolveDefaultProvider = vi.fn();
const mockRegisterMcpTools = vi.fn();
const mockHybridSearch = vi.fn();
const mockResolveLinkedSubagents = vi.fn();
const mockFilterOwnedKbIds = vi.fn();
const mockExploreKbGraph = vi.fn();
const mockLoadUserEnabledMcpServers = vi.fn();
const mockFilterSkillRowsForScope = vi.fn((rows: any[]) => rows);
const mockRegisterArtifactTool = vi.fn(() => ({ manage_artifact: { execute: vi.fn() } }));
const mockLoadEnabledUiTemplateSummaries = vi.fn().mockResolvedValue([]);
const mockRegisterUiTemplateTool = vi.fn(() => ({ load_ui_template: { execute: vi.fn() } }));
const mockResolveUserToolPolicies = vi.fn();

const mockEnv = vi.hoisted(() => ({
  RAG_MODE: "vector",
  TRANSFORM_TOP_K: 5,
}));

vi.mock("@/config/env", () => ({ env: mockEnv }));

vi.mock("@/drizzle/db", () => ({
  db: { select: (...args: unknown[]) => mockSelect(...args) },
}));

vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: (...args: unknown[]) => mockResolveProvider(...args),
}));

vi.mock("@/lib/chat/resolve-default-chat-provider", () => ({
  resolveDefaultChatProvider: (...args: unknown[]) =>
    mockResolveDefaultProvider(...args),
}));

vi.mock("@/lib/chat/register-mcp-tools", () => ({
  registerMcpTools: (...args: unknown[]) => mockRegisterMcpTools(...args),
}));

vi.mock("@/lib/chat/register-artifact-tool", () => ({
  registerArtifactTool: (...args: unknown[]) =>
    (mockRegisterArtifactTool as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@/lib/chat/resolve-ui-template", () => ({
  loadEnabledUiTemplateSummaries: (...args: unknown[]) =>
    mockLoadEnabledUiTemplateSummaries(...args),
}));

vi.mock("@/lib/chat/resolve-user-tool-policies", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/chat/resolve-user-tool-policies")
    >();
  return {
    ...actual,
    resolveUserToolPolicies: (...args: unknown[]) =>
      mockResolveUserToolPolicies.getMockImplementation()
        ? mockResolveUserToolPolicies(...args)
        : actual.resolveUserToolPolicies(
            ...(args as Parameters<typeof actual.resolveUserToolPolicies>),
          ),
  };
});

vi.mock("@/lib/chat/register-ui-template-tool", () => ({
  registerUiTemplateTool: (...args: unknown[]) =>
    (mockRegisterUiTemplateTool as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@/lib/rag/hybrid-search", () => ({
  hybridSearch: (...args: unknown[]) => mockHybridSearch(...args),
}));

vi.mock("@/lib/knowledgebase/filter-owned-kb-ids", () => ({
  filterOwnedKbIds: (...args: unknown[]) => mockFilterOwnedKbIds(...args),
}));

vi.mock("@/lib/rag/explore-kb-graph", () => ({
  exploreKbGraph: (...args: unknown[]) => mockExploreKbGraph(...args),
}));

vi.mock("@/lib/mcp/load-user-enabled-mcp-servers", () => ({
  loadUserEnabledMcpServers: (...args: unknown[]) =>
    mockLoadUserEnabledMcpServers(...args),
}));

vi.mock("@/lib/skills/resolve-context-skills", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/skills/resolve-context-skills")>();
  return {
    ...actual,
    filterSkillRowsForScope: (...args: unknown[]) =>
      (mockFilterSkillRowsForScope as (...a: unknown[]) => unknown[])(...args),
  };
});

vi.mock("@/lib/agents/resolve-linked-subagents", () => ({
  resolveLinkedSubagents: (...args: unknown[]) =>
    mockResolveLinkedSubagents(...args),
}));

describe("loadWorkflowContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "vector";
    mockLoadUserEnabledMcpServers.mockResolvedValue([]);
    mockSelect.mockImplementation(() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([{ id: "kb-1" }, { id: "node-kb" }]),
      }),
    }));
    mockResolveProvider.mockResolvedValue({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: 128000 },
    });
    mockResolveDefaultProvider.mockResolvedValue({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: 128000 },
    });
    mockRegisterMcpTools.mockResolvedValue({
      mcpTools: {},
      toolSourceMap: {},
      mcpCleanup: vi.fn(),
    });
    mockHybridSearch.mockResolvedValue({ ok: true, value: { hits: [{ content: "KB snippet" }], degraded: false } });
    mockResolveLinkedSubagents.mockResolvedValue([]);
    mockFilterOwnedKbIds.mockResolvedValue(["kb-1"]);
    mockExploreKbGraph.mockResolvedValue({
      documents: [{ name: "Manual.pdf", documentType: "pdf", summary: "Guide" }],
    });
  });

  it("loads servers, provider, KB context, skills, subagents, and enables manage_artifact", async () => {
    mockLoadUserEnabledMcpServers.mockResolvedValueOnce([
      { id: "s1", name: "S1" },
      { id: "s2", name: "Pub" },
    ]);

    const ctx = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "My Flow",
        description: "Desc",
        globalContext: "Global",
        modelId: null,
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        subagentIds: ["sub-1"],
        canvasConfig: {
          enabled: true,
          allowedTypes: ["markdown"],
          defaultType: "markdown",
        },
      },
      nodes: [],
    });

    expect(ctx.allServers).toHaveLength(2);
    expect(ctx.kbContext).toContain("KB snippet");
    expect(mockRegisterMcpTools).toHaveBeenCalledWith(expect.anything());
    expect(ctx.mcpTools.manage_artifact).toBeDefined();
    expect(ctx.mcpTools.search_knowledge_base).toBeDefined();
  });

  it("covers file_read RAG mode (owned docs, empty owned, empty docs), vector fallbacks, and skillMode none", async () => {
    mockEnv.RAG_MODE = "file_read";

    // File read with docs
    const res1 = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        description: null,
        globalContext: null,
        modelId: "gpt-4o",
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "none",
        skillIds: null as any,
        subagentIds: [],
        canvasConfig: undefined as any,
      },
      nodes: [],
    });
    expect(res1.kbContext).toContain("Manual.pdf");

    // File read with no owned KB IDs
    mockSelect.mockImplementationOnce(() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([]),
      }),
    }));
    const res2 = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        description: null,
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: ["kb-foreign"],
        tools: null as any,
        skillMode: undefined as any,
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [
        {
          id: "n1",
          type: "ai_step",
          name: "Art",
          position: { x: 0, y: 0 },
          data: {
            kind: "ai_step",
            variableName: "s1",
            prompt: "Go",
            mcpServerIds: [],
            toolIds: [],
            requiresReview: false,
            canvasMode: "markdown",
          },
        },
      ],
    });
    expect(res2.kbContext).toBe("");

    // File read with empty documents + no chat function provider
    mockExploreKbGraph.mockResolvedValueOnce({ documents: [] });
    mockResolveProvider.mockResolvedValueOnce({ modelId: "no-chat", sdkProvider: {} } as any);
    const res3 = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        description: "FallbackDesc",
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
      modelOverride: "custom-model",
    });
    expect(res3.kbContext).toBe("");
  });

  it("handles empty vector search results and non-Error RAG exceptions safely", async () => {
    mockHybridSearch.mockResolvedValueOnce({ ok: true, value: { hits: [], degraded: false } });
    const resEmpty = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "FlowNameOnly",
        description: null,
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
    });
    expect(resEmpty.kbContext).toBe("");

    mockHybridSearch.mockRejectedValueOnce("string error");
    const resThrowStr = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "FlowNameOnly",
        description: null,
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
    });
    expect(resThrowStr.kbContext).toBe("");

    mockHybridSearch.mockRejectedValueOnce(new Error("Qdrant down"));
    const resThrowErr = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "FlowNameOnly",
        description: null,
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
    });
    expect(resThrowErr.kbContext).toBe("");

    mockResolveDefaultProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: undefined },
    });
    const resNoKb = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "NoKB",
        description: null,
        globalContext: null,
        modelId: null,
        knowledgeBaseIds: [],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
    });
    expect(resNoKb.kbContext).toBe("");
  });

  it("applies nodeOverride knowledgeBaseIds, skillMode, skillIds, and subagentIds", async () => {
    mockHybridSearch.mockResolvedValueOnce({ ok: true, value: { hits: [{ content: "Node KB chunk" }], degraded: false } });
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: 128000 },
    });

    const res = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        description: null,
        globalContext: null,
        modelId: "gpt-4o",
        knowledgeBaseIds: ["wf-kb"],
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
      nodeOverride: {
        knowledgeBaseIds: ["node-kb"],
        skillMode: "specific",
        skillIds: ["sk-node"],
        subagentIds: ["builtin:researcher"],
      },
    });

    expect(mockHybridSearch).toHaveBeenCalledWith(
      ["node-kb"],
      "Flow",
      "u1",
      expect.any(Number),
      undefined,
      undefined,
      ["node-kb"],
    );
    expect(res.kbContext).toContain("Node KB chunk");

    mockResolveProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: 128000 },
    });
    const noSkillIdsRes = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        description: null,
        globalContext: null,
        modelId: "gpt-4o",
        knowledgeBaseIds: [],
        tools: [],
        skillMode: "dynamic",
        skillIds: ["sk-wf"],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
      nodeOverride: { skillMode: "specific" },
    });
    expect(noSkillIdsRes.selectedSkills).toEqual([]);
  });

  it("skips registerMcpTools when capTools is false, forwards reasoningEffort on default model, and narrows servers only when step and all subagents have explicit allowlists", async () => {
    mockResolveDefaultProvider.mockResolvedValueOnce({
      modelId: "no-tools-model",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: 8000, capTools: false },
    });

    const noToolsCtx = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        modelId: null,
        reasoningEffort: "low",
        knowledgeBaseIds: undefined,
        tools: [],
        skillMode: "none",
        skillIds: [],
        subagentIds: [],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
      nodeOverride: {
        reasoningEffort: "high",
      },
    });
    await noToolsCtx.mcpCleanup();

    expect(mockResolveDefaultProvider).toHaveBeenCalledWith("u1", "high");
    expect(mockRegisterMcpTools).not.toHaveBeenCalled();

    // Narrows servers ONLY when BOTH step/workflow AND all linkedSubagents have non-empty explicit allowlists
    mockLoadUserEnabledMcpServers.mockResolvedValueOnce([
      { id: "srv-1", name: "Srv1" },
      { id: "srv-2", name: "Srv2" },
    ]);
    mockResolveLinkedSubagents.mockResolvedValueOnce([
      {
        id: "sub-1",
        tools: ["internal:tool:save_memory", "srv-2:tool:fetch", "no-sep"],
        knowledgebaseIds: ["kb-1", "kb-unready"],
      },
    ]);
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
      modelRow: { contextWindow: undefined },
    });
    mockSelect.mockImplementationOnce(() => ({
      from: () => ({
        where: vi.fn().mockResolvedValue([{ id: "kb-1" }]),
      }),
    }));

    const narrowed = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-1",
        name: "Flow",
        modelId: "gpt-4o",
        knowledgeBaseIds: ["kb-1"],
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        subagentIds: ["sub-1"],
        canvasConfig: { enabled: false, allowedTypes: [] },
      },
      nodes: [],
      nodeOverride: {
        mcpServerIds: ["srv-1"],
        toolIds: ["srv-1:tool:read"],
      },
    });
    expect(mockRegisterMcpTools).toHaveBeenCalledWith([
      { id: "srv-1", name: "Srv1" },
      { id: "srv-2", name: "Srv2" },
    ]);
    expect(narrowed.linkedSubagents[0]?.knowledgebaseIds).toEqual(["kb-1"]);
  });

  it("passes userId to registerArtifactTool and loads UI templates + load_ui_template when a step enables interactive UI", async () => {
    const summaries = [
      { name: "kpi-card", description: "KPI", defaultState: { v: 1 } },
    ];
    mockLoadEnabledUiTemplateSummaries.mockResolvedValueOnce(summaries);

    const res = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-ui",
        name: "UI Flow",
        tools: [],
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "any" },
      },
      nodes: [
        {
          id: "n-trig",
          type: "manual_trigger",
          name: "Start",
          position: { x: 0, y: 0 },
          data: { kind: "manual_trigger", variableName: "trigger" },
        },
        {
          id: "n-ui",
          type: "ai_step",
          name: "Build Dashboard",
          position: { x: 0, y: 0 },
          data: {
            kind: "ai_step",
            variableName: "dash",
            prompt: "Render UI",
            mcpServerIds: [],
            toolIds: [],
            canvasMode: "ui",
            requiresReview: false,
          },
        },
      ],
    });

    expect(mockRegisterArtifactTool).toHaveBeenCalledWith("u1");
    expect(mockLoadEnabledUiTemplateSummaries).toHaveBeenCalledWith("u1");
    expect(mockRegisterUiTemplateTool).toHaveBeenCalledWith("u1");
    expect(res.availableUiTemplates).toEqual(summaries);
    expect(res.toolSourceMap.load_ui_template).toBe("Internal");
  });

  it("skips loading UI templates for text-mode steps without interactive_ui toolId", async () => {
    const res = await loadWorkflowContext({
      userId: "u1",
      workflowRow: {
        id: "wf-text",
        name: "Text Flow",
        tools: [],
        canvasConfig: { enabled: true, allowedTypes: ["ui"], defaultType: "ui" },
      },
      nodes: [
        {
          id: "n-text",
          type: "ai_step",
          name: "Text Step",
          position: { x: 0, y: 0 },
          data: {
            kind: "ai_step",
            variableName: "txt",
            prompt: "Reply",
            mcpServerIds: [],
            toolIds: [],
            outputMode: "text",
            requiresReview: false,
          },
        },
      ],
    });

    expect(mockLoadEnabledUiTemplateSummaries).not.toHaveBeenCalled();
    expect(res.availableUiTemplates).toEqual([]);
  });

  it("falls back to actor default chat model when shared workflow owner modelId fails for actor", async () => {
    mockResolveProvider.mockRejectedValueOnce(new Error("Model not found"));

    const res = await loadWorkflowContext({
      userId: "actor-1",
      ownerId: "owner-1",
      workflowRow: {
        id: "wf-shared",
        name: "Shared Flow",
        modelId: "owner-only-model",
      },
      nodes: [],
    });

    expect(mockResolveProvider).toHaveBeenCalledWith(
      "actor-1",
      "owner-only-model",
      undefined,
    );
    expect(mockResolveDefaultProvider).toHaveBeenCalledWith(
      "actor-1",
      undefined,
    );
    expect(res.resolvedProvider?.modelId).toBe("gpt-4o");
  });

  it("wraps MCP tools with workflow file persistence when runId is provided", async () => {
    const rawTool = { execute: vi.fn().mockResolvedValue({ ok: true }) };
    mockRegisterMcpTools.mockResolvedValueOnce({
      mcpTools: { export_xlsx: rawTool },
      toolSourceMap: { export_xlsx: "ExcelMCP" },
      toolServerIdMap: { export_xlsx: "srv-1" },
      toolRawNameMap: { export_xlsx: "export_xlsx" },
      mcpCleanup: vi.fn(),
    });

    const res = await loadWorkflowContext({
      userId: "user-1",
      runId: "run-42",
      workflowRow: { id: "wf-1", name: "Flow" },
      nodes: [],
    });

    expect(res.mcpTools.export_xlsx).not.toBe(rawTool);
    expect(typeof res.mcpTools.export_xlsx?.execute).toBe("function");
  });

  it("reuses prefetchedKbContextByKey when present and falls back to fetch when missing", async () => {
    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ id: "kb-1" }]),
      }),
    });

    const hitRes = await loadWorkflowContext({
      userId: "user-1",
      prefetchedKbContextByKey: { "kb-1": "Prefetched KB body" },
      workflowRow: { id: "wf-1", name: "Flow", knowledgeBaseIds: ["kb-1"] },
      nodes: [],
    });

    expect(hitRes.kbContext).toBe("Prefetched KB body");

    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ id: "kb-1" }]),
      }),
    });
    mockHybridSearch.mockResolvedValueOnce({ ok: true, value: { hits: [
      { content: "Fetched fallback body", filename: "a.md", score: 0.9 },
    ], degraded: false } });

    const missRes = await loadWorkflowContext({
      userId: "user-1",
      prefetchedKbContextByKey: { "kb-other": "Other" },
      workflowRow: { id: "wf-1", name: "Flow", knowledgeBaseIds: ["kb-1"] },
      nodes: [],
    });

    expect(missRes.kbContext).toContain("Fetched fallback body");
  });

  it("omits manage_artifact when blocked by user internal tool overrides", async () => {
    mockResolveUserToolPolicies.mockImplementationOnce(async () => ({
      internalToolOverrides: { manage_artifact: "block" },
      autoApprovedMcpToolsByServer: {},
      blockedMcpToolsByServer: {},
    }));

    const res = await loadWorkflowContext({
      userId: "user-1",
      workflowRow: { id: "wf-1", name: "Flow", canvasConfig: { enabled: true } },
      nodes: [],
    });

    expect(res.mcpTools.manage_artifact).toBeUndefined();
    expect(res.toolSourceMap.manage_artifact).toBeUndefined();
  });
});
