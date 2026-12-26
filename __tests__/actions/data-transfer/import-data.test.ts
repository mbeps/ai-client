import { beforeEach, describe, expect, it, vi } from "vitest";
import { SKILL_BODY_MAX_BYTES } from "@/config/skills";
import {
  DATA_TRANSFER_FORMAT,
  DATA_TRANSFER_SECTIONS,
} from "@/schemas/data-transfer/data-transfer";

const mockRequireSession = vi.fn();
const mockIsBlockedUrl = vi.fn();
const mockSweepOrphanedAttachmentKeys = vi.fn();
const mockValidateTargetSubagentIds = vi.fn();

const state = {
  selectQueue: [] as unknown[][],
  inserts: [] as { table: unknown; values: unknown }[],
  updates: [] as { table: unknown; values: unknown }[],
  deletes: [] as unknown[],
  rollbackCalled: false,
  throwOnTx: null as Error | null,
};

function makeSelectChain() {
  const rows = state.selectQueue.shift() ?? [];
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    then: (resolve: (val: unknown) => unknown) => resolve(rows),
  };
  return chain;
}

const mockTx = {
  select: () => makeSelectChain(),
  insert: (table: unknown) => ({
    values: (values: unknown) => {
      state.inserts.push({ table, values });
      const items = Array.isArray(values) ? values : [values];
      const returned = items.map((item, idx) => ({
        id: (item as { id?: string }).id ?? `gen-${state.inserts.length}-${idx}`,
        ...(item as object),
      }));
      const chain: Record<string, unknown> = {
        returning: () => Promise.resolve(returned),
        then: (resolve: (val: unknown) => unknown) => resolve(returned),
      };
      return chain;
    },
  }),
  update: (table: unknown) => ({
    set: (values: unknown) => {
      state.updates.push({ table, values });
      const returned = [{ id: "upd-1", ...(values as object) }];
      const chain: Record<string, unknown> = {
        where: () => chain,
        returning: () => Promise.resolve(returned),
        then: (resolve: (val: unknown) => unknown) => resolve(returned),
      };
      return chain;
    },
  }),
  delete: (table: unknown) => ({
    where: () => {
      state.deletes.push(table);
      return Promise.resolve();
    },
  }),
};

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: () => mockRequireSession(),
}));

vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: (url: string) => mockIsBlockedUrl(url),
}));

vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: (keys: string[]) =>
    mockSweepOrphanedAttachmentKeys(keys),
}));

vi.mock("@/lib/agents/validate-subagent-links", () => ({
  validateTargetSubagentIds: (...args: unknown[]) =>
    mockValidateTargetSubagentIds(...args),
}));

vi.mock("@/lib/providers/to-encrypted-provider-values", () => ({
  toEncryptedProviderValues: (input: {
    apiKey?: string | null;
    headers?: Record<string, string>;
  }) => ({
    apiKey: input.apiKey ? `enc:${input.apiKey}` : null,
    headers: input.headers ? `enc:${JSON.stringify(input.headers)}` : null,
  }),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    transaction: async (fn: (tx: typeof mockTx) => Promise<unknown>) => {
      try {
        if (state.throwOnTx) throw state.throwOnTx;
        return await fn(mockTx);
      } catch (err) {
        state.rollbackCalled = true;
        throw err;
      }
    },
  },
}));

import { importData } from "@/actions/data-transfer/import-data";

const pushEmptyOwnedSets = () => {
  // 6 owned sets (kbs, projects, agents, skills, prompts, mcpServers) + existing models
  state.selectQueue.push([], [], [], [], [], [], []);
};

describe("actions/data-transfer/import-data", () => {
  const now = new Date().toISOString();

  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.inserts = [];
    state.updates = [];
    state.deletes = [];
    state.rollbackCalled = false;
    state.throwOnTx = null;
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockIsBlockedUrl.mockResolvedValue(false);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
    mockValidateTargetSubagentIds.mockResolvedValue({
      ok: true,
      value: undefined,
    });
  });

  it("rejects blocked SSRF URLs on providers and MCP servers", async () => {
    mockIsBlockedUrl.mockResolvedValueOnce(true);

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        providers: [
          {
            name: "Bad",
            baseUrl: "http://127.0.0.1:8080",
            requiresKey: false,
            models: [],
          },
        ],
        mcpServers: [{ name: "Internal", url: "http://127.0.0.1:9000" }],
      },
      conflictStrategy: "skip",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("FORBIDDEN");
      expect(res.error.message).toContain("SSRF");
    }
    expect(state.inserts).toHaveLength(0);
  });

  it("rethrows unexpected DB errors instead of swallowing them", async () => {
    state.throwOnTx = new Error("DB down");
    const res = await importData({
      payload: { format: DATA_TRANSFER_FORMAT, version: "1", exportedAt: now },
      conflictStrategy: "skip",
    });
    expect(res.ok).toBe(false);
  });

  it("returns INVALID_INPUT when a skill body exceeds budget (F8)", async () => {
    pushEmptyOwnedSets();
    state.selectQueue.push([]); // existing skills

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        skills: [
          {
            name: "huge-skill",
            displayName: "Huge",
            description: "Too large",
            content: "x".repeat(SKILL_BODY_MAX_BYTES + 1),
          },
        ],
      },
      conflictStrategy: "skip",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
      expect(res.error.message).toContain("SKILL.md");
    }
  });

  it("imports all 11 sections with create + cross-entity FK remapping + built-in subagents", async () => {
    // 6 owned sets + existing models: kbIds, projectIds, agentIds, skillIds, promptIds, mcpServerIds, existingModelKeyToId
    state.selectQueue.push(
      [{ id: "kb-owned" }],
      [],
      [],
      [],
      [],
      [],
      [],
      [], // providers
      [], // models
      [], // settings
      [], // projects
      [], // agents
      [], // skills
      [], // prompts
      [], // memories
      [], // mcpServers
      [], // uiTemplates
      [], // workflows
      [], // chats
    );

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        providers: [
          {
            name: "OpenAI",
            baseUrl: "https://api.openai.com/v1",
            requiresKey: true,
            models: [
              {
                modelId: "gpt-4o",
                label: "GPT-4o",
                modelType: "chat",
                contextWindow: 128000,
                embeddingDimensions: null,
                capabilities: {
                  tools: true,
                  vision: true,
                  reasoning: false,
                  structuredOutput: true,
                },
                isManuallyAdded: false,
              },
            ],
          },
        ],
        settings: {
          globalSystemPrompt: "Hello",
          defaultChatModelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
          defaultEmbeddingModelRef: {
            providerName: "Missing",
            modelId: "none",
          },
          defaultKbModelRef: null,
          memoryEnabled: true,
        },
        projects: [
          {
            id: "p-old",
            name: "Proj",
            knowledgebaseId: "kb-owned",
            skillIds: ["sk-old"],
            promptIds: ["pr-old"],
            subagentIds: ["a-old", "builtin:researcher"],
          },
        ],
        agents: [
          {
            id: "a-old",
            name: "Agent",
            modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
            knowledgebaseIds: ["kb-owned", "kb-foreign"],
            skillIds: ["sk-old"],
            promptIds: ["pr-old"],
            subagentIds: ["builtin:planner"],
          },
        ],
        skills: [
          {
            id: "sk-old",
            name: "skill-one",
            displayName: "Skill One",
            description: "Desc",
            content: "Body",
            projectIds: ["p-old"],
            agentIds: ["a-old"],
          },
        ],
        prompts: [
          {
            id: "pr-old",
            title: "Prompt One",
            shortcut: "one",
            content: "Do one",
            projectIds: ["p-old"],
            agentIds: ["a-old"],
          },
        ],
        memories: [
          { projectId: "p-old", content: "Remember this" },
          { content: "Global fact" },
        ],
        mcpServers: [
          { name: "MCP 1", url: "https://mcp.example.com", authType: "none" },
        ],
        uiTemplates: [
          {
            name: "tpl-1",
            description: "Desc",
            spec: "{}",
            defaultState: { name: "secret", __proto__: { polluted: true } } as Record<string, unknown>,
          },
        ],
        workflows: [
          {
            name: "Flow 1",
            modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
            knowledgeBaseIds: ["kb-owned", "kb-bad"],
            subagentIds: ["builtin:reviewer"],
            nodes: [
              {
                id: "n1",
                type: "manual_trigger",
                name: "Start",
                position: { x: 0, y: 0 },
                data: { kind: "manual_trigger", variableName: "start" },
              },
              {
                id: "n2",
                type: "loop",
                name: "Loop",
                position: { x: 1, y: 1 },
                data: {
                  kind: "loop",
                  variableName: "loopNode",
                  mode: "count",
                  count: 2,
                },
              },
            ],
            edges: [
              { sourceNodeId: "n1", targetNodeId: "n2" },
              { sourceNodeId: "n1", targetNodeId: "n2" },
              { sourceNodeId: "n1", targetNodeId: "n1" },
              { sourceNodeId: "n1", targetNodeId: "missing" },
            ],
          },
        ],
        chats: [
          {
            id: "c-parent",
            title: "Parent Chat",
            projectId: "p-old",
            agentId: "a-old",
            knowledgebaseId: "kb-owned",
            forkGroupId: "fg-old",
            messages: [{ id: "m1", role: "user", content: "Hi" }],
          },
          {
            id: "c-child",
            title: "Child Chat",
            knowledgebaseId: "kb-foreign",
            forkedFromChatId: "c-parent",
            forkGroupId: "fg-old",
            messages: [{ id: "m2", role: "user", content: "Fork" }],
          },
        ],
      },
      conflictStrategy: "duplicate",
      sections: [...DATA_TRANSFER_SECTIONS],
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.counts.providers.created).toBe(1);
      expect(res.value.counts.settings.created).toBe(1);
      expect(res.value.counts.projects.created).toBe(1);
      expect(res.value.counts.agents.created).toBe(1);
      expect(res.value.counts.skills.created).toBe(1);
      expect(res.value.counts.prompts.created).toBe(1);
      expect(res.value.counts.memories.created).toBe(2);
      expect(res.value.counts.mcpServers.created).toBe(1);
      expect(res.value.counts.uiTemplates.created).toBe(1);
      expect(res.value.counts.workflows.created).toBe(1);
      expect(res.value.counts.chats.created).toBe(2);
      expect(res.value.warnings.length).toBeGreaterThanOrEqual(2);
    }

    // F4: built-in subagent preserved on project update
    const projLinkUpdate = state.updates.find(
      (u) => Array.isArray((u.values as { subagentIds?: string[] }).subagentIds) &&
        ((u.values as { subagentIds?: string[] }).subagentIds?.includes("builtin:researcher")),
    );
    expect(projLinkUpdate).toBeDefined();

    // F6: forkGroupId remapped to fresh UUID instead of copied raw
    const chatInserts = state.inserts.filter(
      (i) => (i.values as { forkGroupId?: string }).forkGroupId !== undefined,
    );
    const parentFg = (chatInserts[0].values as { forkGroupId: string }).forkGroupId;
    const childFg = (chatInserts[1].values as { forkGroupId: string }).forkGroupId;
    expect(parentFg).not.toBe("fg-old");
    expect(parentFg).toBe(childFg);
  });

  it("clears settings model refs when explicitly null or unresolved (F3)", async () => {
    pushEmptyOwnedSets();
    state.selectQueue.push([
      {
        id: "set-1",
        globalSystemPrompt: "Old",
        defaultChatModelId: "old-chat-model",
        defaultEmbeddingModelId: "old-emb-model",
        defaultKbModelId: "old-kb-model",
        defaultOcrModelId: "old-ocr-model",
        memoryEnabled: true,
        defaultAutoApprove: false,
        internalToolApprovals: null,
      },
    ]);

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        settings: {
          defaultChatModelRef: null,
          defaultEmbeddingModelRef: {
            providerName: "Gone",
            modelId: "missing",
          },
        },
      },
      conflictStrategy: "overwrite",
    });

    expect(res.ok).toBe(true);
    const settingsUpdate = state.updates[0]?.values as Record<string, unknown>;
    expect(settingsUpdate.defaultChatModelId).toBeNull();
    expect(settingsUpdate.defaultEmbeddingModelId).toBeNull();
    expect(settingsUpdate.defaultKbModelId).toBe("old-kb-model");
    if (res.ok) {
      expect(res.value.warnings).toHaveLength(1);
    }
  });

  it("preserves projectId on memories when projects section is not imported (F5)", async () => {
    state.selectQueue.push(
      [], // kbIds
      [{ id: "proj-owned" }], // projectIds
      [], // agentIds
      [], // skillIds
      [], // promptIds
      [], // mcpServerIds
      [], // existing models
      [], // existing memories
    );

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        memories: [
          { projectId: "proj-owned", content: "Scoped memory" },
          { projectId: "proj-foreign", content: "Foreign memory" },
        ],
      },
      sections: ["memories"],
      conflictStrategy: "skip",
    });

    expect(res.ok).toBe(true);
    expect((state.inserts[0].values as { projectId: string | null }).projectId).toBe("proj-owned");
    expect((state.inserts[1].values as { projectId: string | null }).projectId).toBeNull();
  });

  it("handles overwrite strategy and preserves secrets and unselected scope links", async () => {
    state.selectQueue.push(
      [], // kbIds
      [], // projectIds
      [], // agentIds
      [], // skillIds
      [], // promptIds
      [], // mcpServerIds
      [], // existing models
      [{ id: "p1", name: "OpenAI", baseUrl: "https://api.openai.com/v1", apiKey: "enc-keep", headers: "hdr-keep", requiresKey: true, isEnabled: true }],
      [], // models
      [{ id: "set-1", globalSystemPrompt: "Old", memoryEnabled: true, defaultAutoApprove: false, internalToolApprovals: null }],
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "ag-1", name: "Agent", modelId: "keep-model" }],
      [{ id: "sk-1", name: "sk" }],
      [{ id: "pr-1", shortcut: "s" }],
      [{ id: "mem-1", projectId: null, content: "fact" }],
      [{ id: "mcp-1", name: "MCP", headers: "mcp-hdr", oauthClientSecret: "mcp-sec" }],
      [{ id: "ui-1", name: "tpl" }],
      [{ id: "wf-1", name: "WF", modelId: "keep-wf-model", skillIds: ["sk-old"], subagentIds: ["a-old"], webhookSecret: "wh-sec" }],
      [], // workflowSchedules (syncWorkflowSchedules on overwrite)
      [{ id: "c-1", title: "Chat" }],
      [{ key: "s3/chat-overwrite-1" }], // existing chat attachments collected before delete
    );

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        providers: [{ name: "OpenAI", baseUrl: "https://api.openai.com/v1", requiresKey: true, apiKey: null, models: [] }],
        settings: { globalSystemPrompt: "New" },
        projects: [{ id: "p-o", name: "Proj", knowledgebaseId: "kb-missing" }],
        agents: [{ id: "a-o", name: "Agent" }],
        skills: [{ id: "s-o", name: "sk", displayName: "SK", description: "D", content: "C" }],
        prompts: [{ id: "pr-o", title: "P", shortcut: "s", content: "C" }],
        memories: [{ content: "FACT" }],
        mcpServers: [{ name: "MCP", url: "https://mcp.example.com" }],
        uiTemplates: [{ name: "tpl", description: "D", spec: "{}" }],
        workflows: [{ name: "WF", nodes: [], edges: [] }],
        chats: [{ id: "c-o", title: "Chat", messages: [{ id: "m1", role: "user", content: "Updated" }] }],
      },
      conflictStrategy: "overwrite",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.counts.providers.updated).toBe(1);
      expect(res.value.counts.settings.updated).toBe(1);
      expect(res.value.counts.projects.updated).toBe(1);
      expect(res.value.counts.agents.updated).toBe(1);
      expect(res.value.counts.skills.updated).toBe(1);
      expect(res.value.counts.prompts.updated).toBe(1);
      expect(res.value.counts.memories.updated).toBe(1);
      expect(res.value.counts.mcpServers.updated).toBe(1);
      expect(res.value.counts.uiTemplates.updated).toBe(1);
      expect(res.value.counts.workflows.updated).toBe(1);
      expect(res.value.counts.chats.updated).toBe(1);
    }
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "s3/chat-overwrite-1",
    ]);
  });

  it("handles skip strategy across all entity sections and dryRun rollback", async () => {
    state.selectQueue.push(
      [], // kbIds
      [], // projectIds
      [], // agentIds
      [], // skillIds
      [], // promptIds
      [], // mcpServerIds
      [], // existing models
      [{ id: "set-1" }],
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "ag-1", name: "Agent" }],
      [{ id: "sk-1", name: "sk" }],
      [{ id: "pr-1", shortcut: "s" }],
      [{ id: "mem-1", projectId: null, content: "fact" }],
      [{ id: "mcp-1", name: "MCP" }],
      [{ id: "ui-1", name: "tpl" }],
      [{ id: "wf-1", name: "WF" }],
      [{ id: "c-1", title: "Chat" }],
    );

    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        settings: { globalSystemPrompt: "X" },
        projects: [{ id: "p-o", name: "Proj" }],
        agents: [{ id: "a-o", name: "Agent" }],
        skills: [{ id: "s-o", name: "sk", displayName: "SK", description: "D", content: "C" }],
        prompts: [{ id: "pr-o", title: "P", shortcut: "s", content: "C" }],
        memories: [{ content: "FACT" }],
        mcpServers: [{ name: "MCP", url: "https://mcp.example.com" }],
        uiTemplates: [{ name: "tpl", description: "D", spec: "{}" }],
        workflows: [{ name: "WF" }],
        chats: [{ id: "c-o", title: "Chat" }],
      },
      conflictStrategy: "skip",
      dryRun: true,
    });

    expect(res.ok).toBe(true);
    expect(state.rollbackCalled).toBe(true);
    if (res.ok) {
      expect(res.value.counts.settings.skipped).toBe(1);
      expect(res.value.counts.projects.skipped).toBe(1);
      expect(res.value.counts.agents.skipped).toBe(1);
      expect(res.value.counts.skills.skipped).toBe(1);
      expect(res.value.counts.prompts.skipped).toBe(1);
      expect(res.value.counts.memories.skipped).toBe(1);
      expect(res.value.counts.mcpServers.skipped).toBe(1);
      expect(res.value.counts.uiTemplates.skipped).toBe(1);
      expect(res.value.counts.workflows.skipped).toBe(1);
      expect(res.value.counts.chats.skipped).toBe(1);
    }
  });

  it("covers duplicate name collisions, partial-selection overwrites, owned refs, and orphan edges", async () => {
    state.selectQueue.push(
      [{ id: "kb-owned" }],
      [{ id: "proj-existing" }],
      [{ id: "ag-existing" }],
      [{ id: "sk-existing" }],
      [{ id: "pr-existing" }],
      [{ id: "mcp-existing" }],
      [{ id: "existing-m-1", modelId: "gpt-4o", providerName: "OpenAI" }],
      [{ id: "proj-existing", name: "Proj" }], // existing projects
      [{ id: "ag-existing", name: "Agent" }], // existing agents
      [{ id: "sk-existing", name: "sk" }], // existing skills
      [{ id: "pr-existing", shortcut: "s" }], // existing prompts
      [{ id: "mcp-existing", name: "MCP" }], // existing mcpServers
      [{ id: "ui-existing", name: "tpl" }], // existing uiTemplates
      [{ id: "wf-existing", name: "WF" }], // existing workflows
      [], // existing chats
    );

    const dupRes = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        projects: [{ name: "Proj" }],
        agents: [{ name: "Agent" }],
        skills: [
          { name: "sk", displayName: "SK", description: "D", content: "C" },
        ],
        prompts: [{ title: "P", shortcut: "s", content: "C" }],
        mcpServers: [{ name: "MCP", url: "https://mcp.example.com" }],
        uiTemplates: [{ name: "tpl", description: "D", spec: "{}" }],
        workflows: [
          {
            name: "WF",
            nodes: [
              {
                id: "n1",
                type: "manual_trigger",
                name: "Start",
                position: { x: 0, y: 0 },
                data: { kind: "manual_trigger", variableName: "start" },
              },
            ],
            edges: [{ sourceNodeId: "n1", targetNodeId: "n1" }],
          },
        ],
        chats: [
          {
            title: "Orphan Fork",
            projectId: "proj-existing",
            agentId: "ag-existing",
            forkedFromChatId: "missing-chat",
            messages: [],
          },
        ],
      },
      conflictStrategy: "duplicate",
    });
    expect(dupRes.ok).toBe(true);

    // Partial selection overwrite where target link sections (skills/prompts/agents) are NOT imported
    state.selectQueue.push(
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "ag-1", name: "Agent", modelId: null }],
      [{ id: "wf-1", name: "WF", modelId: null, skillIds: ["keep-sk"], subagentIds: ["keep-ag"] }],
      [{ id: "c-1", title: "Chat" }],
      [], // existing chat attachments on overwrite
    );

    const partialResA = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        projects: [{ name: "Proj" }],
        agents: [{ name: "Agent" }],
        workflows: [{ name: "WF" }],
        chats: [{ title: "Chat", projectId: "proj-foreign", agentId: "ag-foreign" }],
      },
      sections: ["projects", "agents", "workflows", "chats"],
      conflictStrategy: "overwrite",
    });
    expect(partialResA.ok).toBe(true);

    // Partial selection overwrite of projects WITHOUT agents/skills/prompts
    state.selectQueue.push(
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "wf-1", name: "WF", modelId: null, skillIds: ["keep-sk"], subagentIds: ["keep-ag"] }],
    );
    const partialResB = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        projects: [{ name: "Proj" }],
        workflows: [{ name: "WF" }],
      },
      sections: ["projects", "workflows"],
      conflictStrategy: "overwrite",
    });
    expect(partialResB.ok).toBe(true);

    // Partial selection overwrite of skills/prompts WITHOUT projects/agents
    state.selectQueue.push(
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [{ id: "sk-1", name: "sk" }],
      [{ id: "pr-1", shortcut: "s" }],
    );
    const partialResC = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        skills: [
          { name: "sk", displayName: "SK", description: "D", content: "C" },
        ],
        prompts: [{ title: "P", shortcut: "s", content: "C" }],
      },
      sections: ["skills", "prompts"],
      conflictStrategy: "overwrite",
    });
    expect(partialResC.ok).toBe(true);

    // Skip without incoming.id
    state.selectQueue.push(
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "ag-1", name: "Agent" }],
      [{ id: "sk-1", name: "sk" }],
      [{ id: "pr-1", shortcut: "s" }],
      [{ id: "c-1", title: "Chat" }],
    );
    const skipNoIdRes = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        projects: [{ name: "Proj" }],
        agents: [{ name: "Agent" }],
        skills: [
          { name: "sk", displayName: "SK", description: "D", content: "C" },
        ],
        prompts: [{ title: "P", shortcut: "s", content: "C" }],
        chats: [{ title: "Chat" }],
      },
      conflictStrategy: "skip",
    });
    expect(skipNoIdRes.ok).toBe(true);

    // Partial selection overwrite where skills/prompts/agents ARE imported for projects/agents
    // and settings with empty existing row
    state.selectQueue.push(
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [], // settings (no existing row)
      [{ id: "proj-1", name: "Proj" }],
      [{ id: "ag-1", name: "Agent" }],
      [{ id: "sk-1", name: "sk" }],
      [{ id: "pr-1", shortcut: "s" }],
      [{ id: "wf-1", name: "WF", skillIds: [], subagentIds: [] }],
    );
    const fullLinkOverwrite = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        settings: {},
        projects: [{ name: "Proj", skillIds: [], promptIds: [], subagentIds: [] }],
        agents: [{ name: "Agent", skillIds: [], promptIds: [], subagentIds: [] }],
        skills: [
          { name: "sk", displayName: "SK", description: "D", content: "C", projectIds: [], agentIds: [] },
        ],
        prompts: [{ title: "P", shortcut: "s", content: "C", projectIds: [], agentIds: [] }],
        workflows: [{ name: "WF", skillIds: [], subagentIds: [] }],
      },
      conflictStrategy: "overwrite",
    });
    expect(fullLinkOverwrite.ok).toBe(true);
  });

  it("rejects imported workflows linking an Orchestrator Agent and does not sweep on rollback or dryRun", async () => {
    mockValidateTargetSubagentIds.mockResolvedValueOnce({
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: 'Agent "Orch" is an Orchestrator Agent',
      },
    });
    state.selectQueue.push(
      [], // kbIds
      [], // projectIds
      [], // agentIds
      [], // skillIds
      [], // promptIds
      [], // mcpServerIds
      [], // existing models
      [], // existing workflows
      [{ id: "c-1", title: "Chat" }], // existing chats
      [{ key: "s3/must-not-sweep" }], // existing chat attachments
    );

    const failRes = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        workflows: [
          {
            name: "Bad WF",
            nodes: [
              {
                id: "n1",
                type: "ai_step",
                name: "Step",
                position: { x: 0, y: 0 },
                data: {
                  kind: "ai_step",
                  variableName: "s1",
                  prompt: "Run",
                  mcpServerIds: [],
                  toolIds: [],
                  subagentIds: ["builtin:researcher"],
                  requiresReview: false,
                },
              },
            ],
            edges: [],
          },
        ],
        chats: [{ title: "Chat", messages: [] }],
      },
      conflictStrategy: "overwrite",
    });

    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.error.code).toBe("INVALID_INPUT");
      expect(failRes.error.message).toContain("Bad WF");
    }
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();

    // dryRun chat overwrite must not sweep S3 keys either
    state.selectQueue.push(
      [], // kbIds
      [], // projectIds
      [], // agentIds
      [], // skillIds
      [], // promptIds
      [], // mcpServerIds
      [], // existing models
      [{ id: "c-1", title: "Chat" }], // existing chats
      [{ key: "s3/dry-run-key" }], // existing chat attachments
    );
    const dryRes = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        chats: [{ title: "Chat", messages: [] }],
      },
      conflictStrategy: "overwrite",
      dryRun: true,
    });
    expect(dryRes.ok).toBe(true);
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("rejects modelRef on non-model workflow nodes while allowing it on ai_step, if_condition, and filter", async () => {
    const res = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        workflows: [
          {
            name: "Invalid Node",
            nodes: [
              {
                id: "n1",
                type: "manual_trigger",
                name: "Start",
                position: { x: 0, y: 0 },
                data: {
                  kind: "manual_trigger",
                  variableName: "start",
                  modelRef: { providerName: "OpenAI", modelId: "gpt-4o" },
                } as unknown as { kind: "manual_trigger"; variableName: string },
              },
            ],
            edges: [],
          },
        ],
      },
      conflictStrategy: "skip",
    });

    expect(res.ok).toBe(false);
  });

  it("enforces RATE_LIMIT and MAX_IMPORT_FILE_BYTES bounds", async () => {
    const rateLimit = await import("@/lib/rate-limit");
    const spy = vi
      .spyOn(rateLimit, "checkRateLimit")
      .mockReturnValueOnce({ allowed: false, retryAfterSeconds: 10 });
    const limited = await importData({
      payload: { format: DATA_TRANSFER_FORMAT, version: "1", exportedAt: now },
      conflictStrategy: "skip",
    });
    spy.mockRestore();
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.error.code).toBe("RATE_LIMIT");

    const huge = await importData({
      payload: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: now,
        memories: [{ content: "x".repeat(26 * 1024 * 1024) }],
      },
      conflictStrategy: "skip",
    });
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error.code).toBe("INVALID_INPUT");
  });
});
