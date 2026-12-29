import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DATA_TRANSFER_FORMAT,
  DATA_TRANSFER_SECTIONS,
} from "@/schemas/data-transfer/data-transfer";

const mockRequireSession = vi.fn();
const mockSelectQueue: unknown[][] = [];

function createChain() {
  const result = mockSelectQueue.shift() ?? [];
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    then: (resolve: (val: unknown) => unknown) => resolve(result),
  };
  return chain;
}

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: () => mockRequireSession(),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: () => createChain(),
  },
}));

import { exportData } from "@/actions/data-transfer/export-data";
import { getExportCounts } from "@/actions/data-transfer/get-export-counts";

describe("actions/data-transfer export actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("returns counts for all sections in a single scalar query and defaults missing/invalid values to 0", async () => {
    mockSelectQueue.push([
      {
        settings: "1",
        providers: "2",
        projects: "3",
        agents: "4",
        prompts: "5",
        skills: "6",
        memories: "7",
        mcpServers: "8",
        uiTemplates: "9",
        workflows: "10",
        chats: "11",
      },
    ]);

    const res = await getExportCounts();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.settings).toBe(1);
      expect(res.value.chats).toBe(11);
    }

    mockSelectQueue.push([]);
    const emptyRes = await getExportCounts();
    expect(emptyRes.ok).toBe(true);
    if (emptyRes.ok) {
      for (const s of DATA_TRANSFER_SECTIONS) {
        expect(emptyRes.value[s]).toBe(0);
      }
    }

    mockSelectQueue.push([{ settings: "not-a-number", chats: null }]);
    const invalidRes = await getExportCounts();
    expect(invalidRes.ok).toBe(true);
    if (invalidRes.ok) {
      expect(invalidRes.value.settings).toBe(0);
      expect(invalidRes.value.chats).toBe(0);
    }
  });

  it("exports all 11 sections with filters, portable modelRefs, and strips secrets + sensitive headers", async () => {
    const now = new Date("2026-12-23T00:00:00.000Z");

    // 1. settings row
    mockSelectQueue.push([
      {
        globalSystemPrompt: "Be helpful",
        defaultChatModelId: "m-1",
        defaultEmbeddingModelId: null,
        defaultKbModelId: "m-missing",
        defaultOcrModelId: null,
        memoryEnabled: true,
        defaultAutoApprove: false,
        internalToolApprovals: null,
      },
    ]);
    // 2. providers
    mockSelectQueue.push([
      {
        id: "p1",
        name: "OpenRouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "secret",
        headers: '{"x":"y"}',
        requiresKey: true,
        isEnabled: true,
      },
      {
        id: "p2",
        name: "Empty",
        baseUrl: "https://empty.example.com/v1",
        apiKey: null,
        requiresKey: false,
        isEnabled: true,
      },
    ]);
    // 3. projects
    mockSelectQueue.push([
      {
        id: "pr1",
        name: "Proj",
        description: "Desc",
        globalPrompt: "GP",
        tools: ["web"],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: ["builtin:researcher"],
        memoryEnabled: true,
        autoSaveMemory: true,
        knowledgebaseId: null,
      },
    ]);
    // 4. agents
    mockSelectQueue.push([
      {
        id: "a1",
        name: "Agent",
        description: null,
        prompt: "P",
        subagentPrompt: null,
        modelId: "m-1",
        reasoningEffort: "low",
        knowledgebaseIds: [],
        tools: null,
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: {
          maxSteps: 10,
          scratchpadAccess: "read_write",
          isolateTools: true,
        },
      },
    ]);
    // 5. prompts
    mockSelectQueue.push([
      {
        id: "pm1",
        title: "Sum",
        shortcut: "sum",
        content: "Summarize",
        projectIds: [],
        agentIds: [],
      },
    ]);
    // 6. skills
    mockSelectQueue.push([
      {
        id: "sk1",
        name: "my-skill",
        displayName: "My Skill",
        description: "Desc",
        content: "# Skill",
        files: [],
        enabled: true,
        projectIds: [],
        agentIds: [],
      },
    ]);
    // 7. memories
    mockSelectQueue.push([{ id: "mem1", projectId: null, content: "Fact" }]);
    // 8. mcpServers
    mockSelectQueue.push([
      {
        id: "mcp1",
        name: "MCP",
        url: "https://mcp.example.com",
        authType: "headers",
        headers: '{"k":"v"}',
        oauthClientId: "cid",
        oauthClientSecret: "sec",
        oauthScope: "read",
        enabled: true,
        alwaysOn: false,
        isPublic: false,
        autoApprovedTools: [],
        blockedTools: [],
      },
    ]);
    // 9. uiTemplates
    mockSelectQueue.push([
      {
        id: "ui1",
        name: "tpl",
        description: "Template",
        spec: "{}",
        defaultState: {},
        enabled: true,
      },
    ]);
    // 10. workflows
    mockSelectQueue.push([
      {
        id: "wf1",
        name: "WF",
        description: null,
        globalContext: null,
        modelId: "m-1",
        reasoningEffort: null,
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: [],
        subagentIds: [],
        requiresFileUpload: false,
        canvasConfig: {},
        approvalConfig: {},
        webhookSecret: "hidden",
      },
      {
        id: "wf2",
        name: "WF2",
        description: null,
        globalContext: null,
        modelId: null,
        reasoningEffort: null,
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: [],
        subagentIds: [],
        requiresFileUpload: false,
        canvasConfig: {},
        approvalConfig: {},
        webhookSecret: null,
      },
    ]);
    // 11. chats
    mockSelectQueue.push([
      {
        id: "c1",
        title: "Chat 1",
        projectId: "pr1",
        agentId: "a1",
        knowledgebaseId: null,
        currentLeafId: "msg1",
        forkedFromChatId: null,
        forkGroupId: null,
      },
      {
        id: "c2",
        title: "Empty Chat",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        currentLeafId: null,
        forkedFromChatId: null,
        forkGroupId: null,
      },
    ]);

    // Second-round queries:
    // settings buildModelRefMap
    mockSelectQueue.push([
      { id: "m-1", modelId: "gpt-4o", providerName: "OpenRouter" },
    ]);
    // providers models
    mockSelectQueue.push([
      {
        id: "m1",
        providerId: "p1",
        modelId: "gpt-4o",
        label: "GPT-4o",
        modelType: "chat",
        contextWindow: 128000,
        embeddingDimensions: null,
        capTools: true,
        capVision: true,
        capReasoning: false,
        capStructuredOutput: true,
        reasoningEffortFormat: "openai",
        modelOptions: '{"temperature":0.2}',
        isManuallyAdded: false,
        isEnabled: true,
      },
      {
        id: "m2",
        providerId: "p1",
        modelId: "legacy",
        label: "Legacy",
        modelType: "unknown",
        contextWindow: 4096,
        embeddingDimensions: null,
        capTools: false,
        capVision: false,
        capReasoning: false,
        capStructuredOutput: false,
        reasoningEffortFormat: "",
        modelOptions: null,
        isManuallyAdded: true,
        isEnabled: false,
      },
    ]);
    // agents buildModelRefMap
    mockSelectQueue.push([
      { id: "m-1", modelId: "gpt-4o", providerName: "OpenRouter" },
    ]);
    // workflow nodes
    mockSelectQueue.push([
      {
        id: "n1",
        workflowId: "wf1",
        type: "http_request",
        name: "Fetch",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "req",
          method: "GET",
          url: "https://admin:s3cr3t@api.example.com/hook?api_key=secret&page=1",
          headers: [
            { key: "Authorization", value: "Bearer secret-token" },
            { key: "X-Custom-Token", value: "tok123" },
            { key: "Content-Type", value: "application/json" },
          ],
        },
      },
      {
        id: "n2",
        workflowId: "wf1",
        type: "manual_trigger",
        name: "Start",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "start" },
      },
      {
        id: "n3",
        workflowId: "wf1",
        type: "ai_step",
        name: "Analyze",
        position: { x: 1, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "analyze",
          prompt: "Go",
          modelId: "m-1",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
    ]);
    // workflow edges
    mockSelectQueue.push([
      {
        id: "e1",
        workflowId: "wf1",
        sourceNodeId: "n2",
        targetNodeId: "n1",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ]);
    // chat messages (runs concurrently before workflow buildModelRefMap resolves after nodes+edges)
    mockSelectQueue.push([
      {
        id: "msg1",
        chatId: "c1",
        role: "user",
        content: "Hi",
        parentId: null,
        metadata: null,
        createdAt: now,
      },
    ]);
    // workflow buildModelRefMap
    mockSelectQueue.push([
      { id: "m-1", modelId: "gpt-4o", providerName: "OpenRouter" },
    ]);

    const res = await exportData({
      sections: [...DATA_TRANSFER_SECTIONS],
      filters: {
        providerIds: ["p1"],
        projectIds: ["pr1"],
        agentIds: ["a1"],
        promptIds: ["pm1"],
        skillIds: ["sk1"],
        memoryIds: ["mem1"],
        mcpServerIds: ["mcp1"],
        uiTemplateIds: ["ui1"],
        workflowIds: ["wf1"],
        chatIds: ["c1"],
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.format).toBe(DATA_TRANSFER_FORMAT);
      expect(res.value.settings?.defaultChatModelRef).toEqual({
        providerName: "OpenRouter",
        modelId: "gpt-4o",
      });
      expect(res.value.settings?.defaultKbModelRef).toBeNull();
      expect(res.value.agents?.[0].modelRef).toEqual({
        providerName: "OpenRouter",
        modelId: "gpt-4o",
      });
      expect(res.value.workflows?.[0].modelRef).toEqual({
        providerName: "OpenRouter",
        modelId: "gpt-4o",
      });
      const httpNode = res.value.workflows?.[0].nodes?.[0];
      expect(httpNode?.data.kind).toBe("http_request");
      if (httpNode?.data.kind === "http_request") {
        expect(httpNode.data.url).toBe(
          "https://api.example.com/hook?api_key=&page=1",
        );
        expect(httpNode.data.headers).toEqual([
          { key: "Authorization", value: "" },
          { key: "X-Custom-Token", value: "" },
          { key: "Content-Type", value: "application/json" },
        ]);
      }
      expect(res.value.workflows?.[0].nodes?.[2]?.data).toMatchObject({
        kind: "ai_step",
        modelRef: { providerName: "OpenRouter", modelId: "gpt-4o" },
      });
      expect(res.value.providers?.[0].apiKey).toBeNull();
      expect(res.value.providers?.[0].models[1].modelType).toBe("chat");
      expect(res.value.providers?.[0].models[1].reasoningEffortFormat).toBe(
        "none",
      );
      expect(res.value.providers?.[1].models).toEqual([]);
      expect(res.value.workflows?.[1].nodes).toEqual([]);
      expect(res.value.chats?.[0].messages).toHaveLength(1);
      expect(res.value.chats?.[1].messages).toEqual([]);
    }
  });

  it("handles empty settings, providers, workflows, and chats cleanly", async () => {
    mockSelectQueue.push([]);
    mockSelectQueue.push([]);
    mockSelectQueue.push([]);
    mockSelectQueue.push([]);

    const res = await exportData({
      sections: ["settings", "providers", "workflows", "chats"],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.settings).toBeUndefined();
      expect(res.value.providers).toEqual([]);
      expect(res.value.workflows).toEqual([]);
      expect(res.value.chats).toEqual([]);
    }
  });

  it("exports sections without filters", async () => {
    for (let i = 0; i < 10; i++) {
      mockSelectQueue.push([]);
    }
    const res = await exportData({
      sections: [
        "providers",
        "projects",
        "agents",
        "prompts",
        "skills",
        "memories",
        "mcpServers",
        "uiTemplates",
        "workflows",
        "chats",
      ],
    });
    expect(res.ok).toBe(true);
  });

  it("handles settings with all null default model IDs", async () => {
    mockSelectQueue.push([
      {
        globalSystemPrompt: null,
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultKbModelId: null,
        defaultOcrModelId: null,
        memoryEnabled: false,
        defaultAutoApprove: true,
        internalToolApprovals: "{}",
      },
    ]);
    const res = await exportData({ sections: ["settings"] });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.settings?.defaultChatModelRef).toBeNull();
    }
  });

  it("resolves modelId slugs and prefers exact row ID matches on slug collision (WF1-02)", async () => {
    // 1. workflows
    mockSelectQueue.push([
      {
        id: "wf-slug",
        name: "Slug WF",
        description: null,
        globalContext: null,
        modelId: "gpt-4o",
        reasoningEffort: null,
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: [],
        subagentIds: [],
        requiresFileUpload: false,
        canvasConfig: {},
        approvalConfig: {},
        webhookSecret: null,
      },
      {
        id: "wf-id",
        name: "Exact ID WF",
        description: null,
        globalContext: null,
        modelId: "model-row-2",
        reasoningEffort: null,
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: [],
        subagentIds: [],
        requiresFileUpload: false,
        canvasConfig: {},
        approvalConfig: {},
        webhookSecret: null,
      },
    ]);
    // 2. nodes
    mockSelectQueue.push([]);
    // 3. edges
    mockSelectQueue.push([]);
    // 4. buildModelRefMap (two providers share slug "gpt-4o"; first slug wins, exact row ID always wins)
    mockSelectQueue.push([
      { id: "model-row-1", modelId: "gpt-4o", providerName: "OpenAI" },
      { id: "model-row-2", modelId: "gpt-4o", providerName: "OpenRouter" },
    ]);

    const res = await exportData({ sections: ["workflows"] });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.workflows?.[0].modelRef).toEqual({
        providerName: "OpenAI",
        modelId: "gpt-4o",
      });
      expect(res.value.workflows?.[1].modelRef).toEqual({
        providerName: "OpenRouter",
        modelId: "gpt-4o",
      });
    }
  });
});
