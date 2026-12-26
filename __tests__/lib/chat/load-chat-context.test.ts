// ── queue-based DB mock ──────────────────────────────────────────────────────
// Each queued entry is consumed by one `where()` call, in call order.
const chainable = vi.hoisted(() => {
  const c: any = {
    select: vi.fn(),
    from: vi.fn(),
    leftJoin: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
  };
  let queued: unknown[][] = [];
  const installWhere = () => {
    c.where.mockImplementation(() => {
      const rows = queued.shift() ?? [];
      const p: any = Promise.resolve(rows);
      p.limit = () => Promise.resolve(rows);
      return p;
    });
  };
  installWhere();
  (c as any).__queueWhere = (rows: unknown[]) => {
    queued.push(rows);
  };
  (c as any).__resetQueue = () => {
    queued = [];
  };
  (c as any).__installWhere = installWhere;
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: vi.fn(() => true),
}));
vi.mock("@/lib/permissions/get-access", () => ({
  getAccess: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/memory/retrieve-relevant-memories", () => ({
  retrieveRelevantMemories: vi
    .fn()
    .mockResolvedValue({ global: [], project: [] }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { encrypt } from "@/lib/encryption/encrypt";
import { loadChatContext } from "@/lib/chat/load-chat-context";

beforeEach(() => {
  vi.clearAllMocks();
  chainable.select.mockReturnValue(chainable);
  chainable.from.mockReturnValue(chainable);
  chainable.leftJoin.mockReturnValue(chainable);
  chainable.innerJoin.mockReturnValue(chainable);
  // clearAllMocks keeps implementations, but re-install defensively since the
  // impl closes over a `queued` array that must stay shared with __queueWhere
  chainable.__installWhere();
  chainable.__resetQueue();
});

describe("loadChatContext KB ownership", () => {
  it("resolves activeKb for the owner's own knowledgebase", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: "kb-1",
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "kb-1", indexStatus: "ready" }]); // own KB found
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.activeKbIds).toEqual(["kb-1"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("maps activeKbIds directly to ready rows when earlier KB is not ready", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([
      { id: "kb-1", indexStatus: "indexing" },
      { id: "kb-2", indexStatus: "ready" },
    ]);
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1", undefined, [
      "kb-1",
      "kb-2",
    ]);

    expect(ctx.activeKbIds).toEqual(["kb-2"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("returns null agentRow when custom agentId is not found", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        agentId: "missing-agent",
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // loadAgentSummary -> not found
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.agentRow).toBeNull();
  });

  it("treats another user's knowledgebase id as no active KB", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: "kb-2",
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // ownership filter excludes other user's KB
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.kbIsReady).toBe(false);
  });

  it("decrypts encrypted MCP server headers for personal and installed servers", async () => {
    const encryptedPersonal = encrypt(
      JSON.stringify({ "X-Personal": "p-secret" }),
    );
    const encryptedInstalled = encrypt(
      JSON.stringify({ "X-Installed": "i-secret" }),
    );

    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([
      {
        id: "srv-1",
        name: "Personal Server",
        url: "https://personal.example.com/mcp",
        headers: encryptedPersonal,
      },
    ]);
    chainable.__queueWhere([
      {
        id: "srv-2",
        name: "Installed Server",
        url: "https://installed.example.com/mcp",
        headers: encryptedInstalled,
      },
    ]);
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.servers).toEqual([
      {
        id: "srv-1",
        name: "Personal Server",
        url: "https://personal.example.com/mcp",
        headers: JSON.stringify({ "X-Personal": "p-secret" }),
        authType: "headers",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
        autoApprovedTools: [],
        blockedTools: [],
        userId: "user-1",
      },
      {
        id: "srv-2",
        name: "Installed Server",
        url: "https://installed.example.com/mcp",
        headers: JSON.stringify({ "X-Installed": "i-secret" }),
        authType: "headers",
        oauthClientId: null,
        oauthClientSecret: null,
        oauthScope: null,
        autoApprovedTools: [],
        blockedTools: [],
        userId: "user-1",
      },
    ]);
  });

  it("throws ChatNotFoundError when chat row does not exist", async () => {
    chainable.__queueWhere([]); // chat not found
    await expect(loadChatContext("missing-chat", "user-1")).rejects.toThrow();
  });

  it("resolves project, assistant, filtered servers, and matched skills", async () => {
    // 1. Initial chat and project lookup (left-joined)
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: "proj-1",
        assistantId: null,
        knowledgebaseId: null,
        projectTableId: "proj-1",
        projectGlobalPrompt: "Project Instructions",
        projectKnowledgebaseId: "proj-kb",
      },
    ]);

    // In Promise.all:
    // 2. Assistant lookup (using selectedAssistantId)
    chainable.__queueWhere([{ userId: "user-1", prompt: "Assistant Prompt" }]);

    // 3. Personal MCP servers
    chainable.__queueWhere([{ id: "srv-1", name: "Personal Server" }]);

    // 4. Installed MCP servers
    chainable.__queueWhere([{ id: "srv-2", name: "Public Server" }]);

    // 5. KB readiness check (for activeKbId = "proj-kb" inherited from project)
    chainable.__queueWhere([{ id: "proj-kb", indexStatus: "ready" }]);

    // 6. User skills
    chainable.__queueWhere([
      { id: "sk-1", name: "skill-one", displayName: "Skill One", description: "First" },
      { id: "sk-2", name: "skill-two", displayName: "Skill Two", description: "Second" },
    ]);

    const ctx = await loadChatContext(
      "chat-1",
      "user-1",
      ["srv-1"],
      undefined,
      "asst-1",
      ["skill-two"],
    );

    expect(ctx.projectRow?.globalPrompt).toBe("Project Instructions");
    expect(ctx.projectRow?.knowledgebaseId).toBe("proj-kb");
    expect(ctx.activeKbIds).toEqual(["proj-kb"]);
    expect(ctx.kbIsReady).toBe(true);
    expect(ctx.agentRow?.prompt).toBe("Assistant Prompt");
    expect(ctx.servers).toHaveLength(1);
    expect(ctx.servers[0].id).toBe("srv-1");
    expect(ctx.selectedSkills).toHaveLength(1);
    expect(ctx.selectedSkills[0].name).toBe("skill-two");
    // Pre-loaded skills are fully injected, so they are omitted from the catalog.
    expect(ctx.availableSkills).toHaveLength(1);
    expect(ctx.availableSkills[0].name).toBe("skill-one");
  });

  it("inherits knowledgebase from project when chat has no knowledgebase", async () => {
    // 1. Initial joined chat + project lookup
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: "proj-1",
        assistantId: null,
        knowledgebaseId: null,
        projectTableId: "proj-1",
        projectGlobalPrompt: "Project Prompt",
        projectKnowledgebaseId: "proj-kb-1",
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "proj-kb-1", indexStatus: "ready" }]); // project KB found and ready
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.activeKbIds).toEqual(["proj-kb-1"]);
    expect(ctx.kbIsReady).toBe(true);
    expect(ctx.projectRow?.knowledgebaseId).toBe("proj-kb-1");
  });

  it("prioritizes chat knowledgebase over project knowledgebase", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: "proj-1",
        assistantId: null,
        knowledgebaseId: "chat-kb-1",
        projectTableId: "proj-1",
        projectGlobalPrompt: "Project Prompt",
        projectKnowledgebaseId: "proj-kb-1",
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "chat-kb-1", indexStatus: "ready" }]); // chat KB found and ready
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.activeKbIds).toEqual(["chat-kb-1"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("prioritizes selectedKbIds over both chat and project knowledgebase", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: "proj-1",
        assistantId: null,
        knowledgebaseId: "chat-kb-1",
        projectTableId: "proj-1",
        projectGlobalPrompt: "Project Prompt",
        projectKnowledgebaseId: "proj-kb-1",
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "override-kb-1", indexStatus: "ready" }]); // override KB found and ready
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1", undefined, [
      "override-kb-1",
    ]);

    expect(ctx.activeKbIds).toEqual(["override-kb-1"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("handles multiple selectedKbIds and filters to only ready KBs", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    // KB query for multiple KBs returns one ready, one indexing
    chainable.__queueWhere([
      { id: "kb-1", indexStatus: "ready" },
      { id: "kb-2", indexStatus: "indexing" },
    ]);
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1", undefined, [
      "kb-1",
      "kb-2",
    ]);

    expect(ctx.activeKbIds).toEqual(["kb-1"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("maps activeKbIds directly to ready rows when earlier KB is not ready", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([
      { id: "kb-1", indexStatus: "indexing" },
      { id: "kb-2", indexStatus: "ready" },
    ]);
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1", undefined, [
      "kb-1",
      "kb-2",
    ]);

    expect(ctx.activeKbIds).toEqual(["kb-2"]);
    expect(ctx.kbIsReady).toBe(true);
  });

  it("returns null agentRow when custom agentId is not found", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        agentId: "missing-agent",
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([]); // loadAgentSummary -> not found
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.agentRow).toBeNull();
  });

  it("returns empty servers array when selectedServerIds is explicitly empty", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    chainable.__queueWhere([{ id: "srv-1", name: "Server" }]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    const ctx = await loadChatContext("chat-1", "user-1", []);

    expect(ctx.servers).toEqual([]);
  });

  it("returns a null assistantRow when the assistant lookup matches no row", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        assistantId: "asst-missing",
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
      },
    ]);
    // The assistant query runs first inside Promise.all; an empty result set
    // selects the `?? null` arm rather than `rows[0]`.
    chainable.__queueWhere([]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.agentRow).toBeNull();
  });

  it("returns the agent row when the lookup matches a custom agent", async () => {
    chainable.__queueWhere([
      {
        id: "chat-1",
        projectId: null,
        agentId: "agent-1",
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([
      {
        id: "agent-1",
        userId: "user-1",
        name: "Terse Agent",
        prompt: "Be terse",
        skillMode: "dynamic",
        skillIds: [],
        knowledgebaseIds: ["kb-agent-1"],
        subagentIds: ["builtin:researcher"],
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "kb-agent-1", indexStatus: "ready" }]); // agent KB
    chainable.__queueWhere([]); // user skills

    const ctx = await loadChatContext("chat-1", "user-1");

    expect(ctx.agentRow).toMatchObject({ id: "agent-1", prompt: "Be terse" });
    expect(ctx.activeKbIds).toEqual(["kb-agent-1"]);
    expect(ctx.linkedSubagents.map((a) => a.id)).toEqual(["builtin:researcher"]);
  });

  it("resolves built-in agent directly without querying agent table and resolves custom linkedSubagents", async () => {
    chainable.__queueWhere([
      {
        id: "chat-2",
        projectId: "proj-1",
        agentId: "builtin:researcher",
        knowledgebaseId: null,
        projectTableId: "proj-1",
        projectGlobalPrompt: "Project prompt",
        projectKnowledgebaseId: null,
        projectSubagentIds: ["custom-leaf-1"],
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // user skills
    chainable.__queueWhere([
      {
        id: "custom-leaf-1",
        userId: "user-1",
        name: "Leaf Worker",
        description: "Does leaf work",
        prompt: "Leaf prompt",
        subagentPrompt: null,
        modelId: null,
        knowledgebaseIds: [],
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: { maxSteps: 8, scratchpadAccess: "read_only", isolateTools: true },
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);

    const ctx = await loadChatContext("chat-2", "user-1");

    expect(ctx.agentRow?.id).toBe("builtin:researcher");
    expect(ctx.linkedSubagents.map((a) => a.id)).toEqual(["custom-leaf-1"]);
  });

  it("uses selectedSubagentIds override when provided and falls back to linkable built-ins otherwise", async () => {
    chainable.__queueWhere([
      {
        id: "chat-3",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    const defaultCtx = await loadChatContext("chat-3", "user-1");
    expect(defaultCtx.linkedSubagents.map((a) => a.id)).toEqual([
      "builtin:researcher",
      "builtin:planner",
      "builtin:reviewer",
      "builtin:worker",
    ]);

    chainable.__queueWhere([
      {
        id: "chat-3",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    const overrideCtx = await loadChatContext(
      "chat-3",
      "user-1",
      undefined,
      undefined,
      undefined,
      undefined,
      ["builtin:planner"],
    );
    expect(overrideCtx.linkedSubagents.map((a) => a.id)).toEqual(["builtin:planner"]);
    expect(overrideCtx.subagentServers).toEqual([]);
  });

  it("populates subagentServers from linkedSubagents tools even when parent selectedServerIds is empty", async () => {
    chainable.__queueWhere([
      {
        id: "chat-sub-srv",
        projectId: null,
        agentId: "orch-1",
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([
      {
        id: "orch-1",
        userId: "user-1",
        name: "Orchestrator",
        prompt: "Orchestrate",
        skillMode: "dynamic",
        skillIds: [],
        knowledgebaseIds: [],
        subagentIds: ["sub-mcp-1"],
      },
    ]);
    chainable.__queueWhere([
      { id: "srv-sub", name: "Subagent MCP", url: "https://sub.example.com/mcp" },
      { id: "srv-unused", name: "Unused MCP", url: "https://unused.example.com/mcp" },
    ]);
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // user skills
    chainable.__queueWhere([
      {
        id: "sub-mcp-1",
        userId: "user-1",
        name: "Maruf MCP Researcher",
        description: "Uses MCP",
        prompt: "Search MCP",
        subagentPrompt: null,
        modelId: null,
        knowledgebaseIds: [],
        tools: ["srv-sub:tool:web_search", "internal:tool:search_knowledge_base"],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: { maxSteps: 8, scratchpadAccess: "read_only", isolateTools: true },
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ]);

    const ctx = await loadChatContext("chat-sub-srv", "user-1", []);

    expect(ctx.servers).toEqual([]);
    expect(ctx.subagentServers).toHaveLength(1);
    expect(ctx.subagentServers[0].id).toBe("srv-sub");

    // Also test retrieveRelevantMemories rejection fallback
    const { retrieveRelevantMemories } = await import(
      "@/lib/memory/retrieve-relevant-memories"
    );
    vi.mocked(retrieveRelevantMemories).mockRejectedValueOnce(
      new Error("Memory DB error"),
    );
    chainable.__queueWhere([
      {
        id: "chat-mem-err",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    const memErrCtx = await loadChatContext("chat-mem-err", "user-1");
    expect(memErrCtx.userMemories).toEqual([]);
    expect(memErrCtx.projectMemories).toEqual([]);

    const memoryEnabled = Promise.resolve(false);
    chainable.__queueWhere([
      {
        id: "chat-mem-opt",
        projectId: "proj-1",
        agentId: null,
        knowledgebaseId: null,
        projectTableId: "proj-1",
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    await loadChatContext(
      "chat-mem-opt",
      "user-1",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      memoryEnabled,
    );
    expect(retrieveRelevantMemories).toHaveBeenCalledWith("user-1", {
      projectId: "proj-1",
      memoryEnabled,
    });

    // When project disables memory, retrieveRelevantMemories receives memoryEnabled: false
    chainable.__queueWhere([
      {
        id: "chat-mem-disabled-proj",
        projectId: "proj-off",
        agentId: null,
        knowledgebaseId: null,
        projectTableId: "proj-off",
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
        projectMemoryEnabled: false,
        projectAutoSaveMemory: true,
      },
    ]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);
    chainable.__queueWhere([]);

    const disabledProjCtx = await loadChatContext(
      "chat-mem-disabled-proj",
      "user-1",
    );
    expect(disabledProjCtx.projectRow?.memoryEnabled).toBe(false);
    expect(disabledProjCtx.projectRow?.autoSaveMemory).toBe(true);
    expect(retrieveRelevantMemories).toHaveBeenLastCalledWith("user-1", {
      projectId: "proj-off",
      memoryEnabled: false,
    });
  });

  it("returns minimal context when chatRow.workflowId is set", async () => {
    chainable.__queueWhere([
      {
        id: "chat-wf-builder",
        workflowId: "wf-123",
        projectId: null,
        agentId: null,
        knowledgebaseId: null,
        projectTableId: null,
        projectGlobalPrompt: null,
        projectKnowledgebaseId: null,
        projectSubagentIds: [],
      },
    ]);

    const ctx = await loadChatContext("chat-wf-builder", "user-1");
    expect(ctx.chatRow.workflowId).toBe("wf-123");
    expect(ctx.projectRow).toBeNull();
    expect(ctx.agentRow).toBeNull();
    expect(ctx.servers).toEqual([]);
  });

  it("resolves shared project and shared agent config under their owners when actor holds use access", async () => {
    const { getAccess } = await import("@/lib/permissions/get-access");
    vi.mocked(getAccess)
      .mockResolvedValueOnce({ role: "user", ownerId: "owner-proj" })
      .mockResolvedValueOnce({ role: "user", ownerId: "owner-agent" });

    chainable.__queueWhere([
      {
        id: "chat-shared-cfg",
        projectId: "proj-shared",
        agentId: "agent-shared",
        knowledgebaseId: null,
        workflowId: null,
        projectTableId: "proj-shared",
        projectUserId: "owner-proj",
        projectGlobalPrompt: "Owner project prompt",
        projectKnowledgebaseId: "kb-shared",
        projectSkillMode: "dynamic",
        projectSkillIds: [],
        projectSubagentIds: [],
        projectMemoryEnabled: true,
        projectAutoSaveMemory: true,
      },
    ]);
    chainable.__queueWhere([
      {
        id: "agent-shared",
        userId: "owner-agent",
        name: "Shared Agent",
        prompt: "Owner agent prompt",
        skillMode: "dynamic",
        skillIds: [],
        knowledgebaseIds: [],
        subagentIds: [],
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "kb-shared", indexStatus: "ready" }]); // project KB
    chainable.__queueWhere([]); // owner skills

    const ctx = await loadChatContext("chat-shared-cfg", "actor-1");

    expect(ctx.projectRow?.globalPrompt).toBe("Owner project prompt");
    expect(ctx.agentRow?.id).toBe("agent-shared");
    expect(ctx.activeKbIds).toEqual(["kb-shared"]);
  });

  it("drops shared project and shared agent when actor no longer holds use access", async () => {
    const { getAccess } = await import("@/lib/permissions/get-access");
    vi.mocked(getAccess)
      .mockResolvedValueOnce({ role: "viewer", ownerId: "owner-proj" })
      .mockResolvedValueOnce(null);

    chainable.__queueWhere([
      {
        id: "chat-revoked-cfg",
        projectId: "proj-revoked",
        agentId: "agent-revoked",
        knowledgebaseId: null,
        workflowId: null,
        projectTableId: "proj-revoked",
        projectUserId: "owner-proj",
        projectGlobalPrompt: "Secret prompt",
        projectKnowledgebaseId: null,
        projectSkillMode: "dynamic",
        projectSkillIds: [],
        projectSubagentIds: [],
        projectMemoryEnabled: true,
        projectAutoSaveMemory: true,
      },
    ]);
    chainable.__queueWhere([
      {
        id: "agent-revoked",
        userId: "owner-agent",
        name: "Revoked Agent",
        prompt: "Secret",
        skillMode: "dynamic",
        skillIds: [],
        knowledgebaseIds: [],
        subagentIds: [],
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([]); // skills

    const ctx = await loadChatContext("chat-revoked-cfg", "actor-1");

    expect(ctx.projectRow).toBeNull();
    expect(ctx.agentRow).toBeNull();
  });

  it("isolates actor overrides (selectedAgentId, selectedKbIds, selectedSubagentIds) and strips unshared project skill config", async () => {
    const { getAccess } = await import("@/lib/permissions/get-access");
    const { accessibleWhere } = await import(
      "@/lib/permissions/accessible-where"
    );
    const { retrieveRelevantMemories } = await import(
      "@/lib/memory/retrieve-relevant-memories"
    );
    vi.mocked(getAccess)
      .mockResolvedValueOnce({ role: "viewer", ownerId: "owner-proj" })
      .mockResolvedValueOnce(null);

    chainable.__queueWhere([
      {
        id: "chat-shared",
        projectId: "proj-unshared",
        agentId: null,
        knowledgebaseId: null,
        workflowId: null,
        projectTableId: "proj-unshared",
        projectUserId: "owner-proj",
        projectGlobalPrompt: "Secret",
        projectKnowledgebaseId: "kb-secret",
        projectSkillMode: "specific",
        projectSkillIds: ["sk-secret"],
        projectSubagentIds: ["sub-secret"],
        projectMemoryEnabled: true,
        projectAutoSaveMemory: true,
      },
    ]);
    chainable.__queueWhere([
      {
        id: "agent-owner-private",
        userId: "owner-1",
        name: "Private Agent",
        prompt: "Secret",
        skillMode: "dynamic",
        skillIds: [],
        knowledgebaseIds: ["kb-owner-private"],
        subagentIds: [],
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([{ id: "kb-actor", indexStatus: "ready" }]); // selectedKbIds
    chainable.__queueWhere([]); // actor skills
    chainable.__queueWhere([]); // owner skills (projectOwnerId = owner-1 !== actor-1)
    chainable.__queueWhere([]); // selectedSubagentIds resolved under actor-1

    const ctx = await loadChatContext(
      "chat-shared",
      "actor-1",
      undefined,
      ["kb-actor"],
      "agent-owner-private",
      undefined,
      ["custom-sub-1"],
      undefined,
      "owner-1",
    );

    expect(ctx.projectRow).toBeNull();
    expect(ctx.agentRow).toBeNull();
    expect(ctx.skillMode).toBe("dynamic");
    expect(ctx.skillIds).toEqual([]);
    expect(ctx.configKbIds).toEqual([]);
    expect(ctx.activeKbIds).toEqual(["kb-actor"]);
    expect(accessibleWhere).toHaveBeenCalledWith(
      "knowledgebase",
      "actor-1",
      "use",
    );
    expect(accessibleWhere).toHaveBeenCalledWith("agent", "actor-1", "use");
    expect(retrieveRelevantMemories).toHaveBeenCalledWith("actor-1", {
      projectId: null,
      memoryEnabled: undefined,
    });
  });

  it("includes owner-configured skills in specific mode without leaking unshared owner skills into catalog", async () => {
    const { getAccess } = await import("@/lib/permissions/get-access");
    vi.mocked(getAccess).mockResolvedValueOnce({
      role: "user",
      ownerId: "owner-1",
    });

    chainable.__queueWhere([
      {
        id: "chat-shared-skills",
        projectId: "proj-shared",
        agentId: null,
        knowledgebaseId: null,
        workflowId: null,
        projectTableId: "proj-shared",
        projectUserId: "owner-1",
        projectGlobalPrompt: "Prompt",
        projectKnowledgebaseId: null,
        projectSkillMode: "specific",
        projectSkillIds: ["sk-cfg", "sk-actor"],
        projectSubagentIds: [],
        projectMemoryEnabled: true,
        projectAutoSaveMemory: true,
      },
    ]);
    chainable.__queueWhere([]); // personal mcp servers
    chainable.__queueWhere([]); // installed mcp servers
    chainable.__queueWhere([
      {
        id: "sk-actor",
        name: "actor-skill",
        displayName: "Actor Skill",
        description: "Actor",
        content: "A",
      },
    ]); // actorSkills
    chainable.__queueWhere([
      {
        id: "sk-cfg",
        name: "cfg-skill",
        displayName: "Config Skill",
        description: "Configured",
        content: "C",
      },
      {
        id: "sk-private",
        name: "private-skill",
        displayName: "Private Skill",
        description: "Secret",
        content: "S",
        agentIds: ["other-agent"],
      },
      {
        id: "sk-no-agents",
        name: "no-agents-skill",
        displayName: "No Agents Skill",
        description: "Secret",
        content: "S",
      },
      {
        id: "sk-actor",
        name: "actor-skill",
        displayName: "Actor Skill",
        description: "Actor",
        content: "A",
      },
    ]); // ownerSkills

    const ctx = await loadChatContext(
      "chat-shared-skills",
      "actor-1",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "owner-1",
    );

    expect(ctx.selectedSkills.map((s) => s.id)).toEqual(["sk-actor", "sk-cfg"]);
    expect(ctx.availableSkills.map((s) => s.name)).toEqual([]);
    expect(ctx.userSkills?.map((s) => s.id)).toEqual([
      "sk-actor",
      "sk-cfg",
    ]);
  });
});
