import { describe, expect, it, vi } from "vitest";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { constructSubagentPrompt } from "@/lib/subagents/construct-subagent-prompt";
import { createSubagentDispatchTool } from "@/lib/subagents/create-subagent-dispatch-tool";
import {
  filterToolsForAgent,
  resolveTargetAgent,
} from "@/lib/subagents/subagent-dispatch-helpers";
import { getSubagentTools } from "@/lib/subagents/get-subagent-tools";
import { registerScratchpadTools } from "@/lib/subagents/register-subagent-tools";
import type { Agent } from "@/types/agent/agent";
import * as aiModule from "ai";

vi.mock("@/lib/subagents/register-subagent-tools", () => ({
  registerScratchpadTools: vi.fn((context) => ({
    scratchpad_write: {
      description: `write-${context.workerRole}`,
      workerRole: context.workerRole,
    },
    scratchpad_read: { description: "read" },
    scratchpad_list: { description: "list" },
  })),
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof aiModule>();
  return {
    ...actual,
    ToolLoopAgent: vi.fn(),
    streamText: vi.fn(),
    readUIMessageStream: vi.fn(),
    toUIMessageStream: vi.fn(),
    isStepCount: vi.fn().mockReturnValue("step-count-checker"),
  };
});

describe("subagent-dispatch-tool", () => {
  describe("getSubagentTools", () => {
    it("strictly strips delegate_task and manage_artifact", () => {
      const mockTools = {
        delegate_task: { description: "delegate" },
        [INTERNAL_TOOL_IDS.DELEGATE_TASK]: { description: "delegate internal" },
        manage_artifact: { description: "manage artifact" },
        [INTERNAL_TOOL_IDS.MANAGE_ARTIFACT]: { description: "manage artifact full" },
        scratchpad_write: { description: "write" },
        scratchpad_read: { description: "read" },
        search_knowledge_base: { description: "kb" },
      };

      const result = getSubagentTools(mockTools);

      expect(result).toHaveProperty("scratchpad_write");
      expect(result).toHaveProperty("scratchpad_read");
      expect(result).toHaveProperty("search_knowledge_base");

      // Verify strict exclusion
      expect(result).not.toHaveProperty("delegate_task");
      expect(result).not.toHaveProperty(INTERNAL_TOOL_IDS.DELEGATE_TASK);
      expect(result).not.toHaveProperty("manage_artifact");
      expect(result).not.toHaveProperty(INTERNAL_TOOL_IDS.MANAGE_ARTIFACT);
    });

    it("strictly strips app tools and skill mutation tools while preserving read-only and other tools", () => {
      const mockTools = {
        create_skill: { description: "create" },
        update_skill: { description: "update" },
        write_skill_file: { description: "write file" },
        delete_skill_file: { description: "delete file" },
        [INTERNAL_TOOL_IDS.MANAGE_SKILL]: { description: "manage skill" },
        [INTERNAL_TOOL_IDS.APP_TOOLS]: { description: "app tools" },
        app_help: { description: "help" },
        search_app_tools: { description: "search" },
        inspect_workspace: { description: "inspect" },
        manage_skill: { description: "manage skill" },
        manage_project: { description: "manage project" },
        manage_agent: { description: "manage agent" },
        manage_prompt: { description: "manage prompt" },
        manage_workflow: { description: "manage workflow" },
        read_skill_file: { description: "read file" },
        load_skill: { description: "load skill" },
        custom_tool: { description: "custom" },
      };

      const result = getSubagentTools(mockTools);

      expect(result).toHaveProperty("read_skill_file");
      expect(result).toHaveProperty("load_skill");
      expect(result).toHaveProperty("custom_tool");
      expect(result).not.toHaveProperty("create_skill");
      expect(result).not.toHaveProperty("update_skill");
      expect(result).not.toHaveProperty("write_skill_file");
      expect(result).not.toHaveProperty("delete_skill_file");
      expect(result).not.toHaveProperty(INTERNAL_TOOL_IDS.MANAGE_SKILL);
      expect(result).not.toHaveProperty(INTERNAL_TOOL_IDS.APP_TOOLS);
      expect(result).not.toHaveProperty("app_help");
      expect(result).not.toHaveProperty("search_app_tools");
      expect(result).not.toHaveProperty("inspect_workspace");
      expect(result).not.toHaveProperty("manage_skill");
      expect(result).not.toHaveProperty("manage_project");
      expect(result).not.toHaveProperty("manage_agent");
      expect(result).not.toHaveProperty("manage_prompt");
      expect(result).not.toHaveProperty("manage_workflow");
    });
  });

  describe("constructSubagentPrompt", () => {
    it("contains role, constraints, and reporting contract", () => {
      const prompt = constructSubagentPrompt({
        isSubagent: true,
        agentRole: "researcher",
      });

      expect(prompt).toContain("Role: RESEARCHER");
      expect(prompt).toContain("depth limit d=1");
      expect(prompt).toContain("cannot manipulate the user's canvas");
      expect(prompt).toContain("REPORTING CONTRACT");
      expect(prompt).toContain("STATUS: DONE");
      expect(prompt).toContain("scratchpad_write");
    });

    it("combines custom agent prompt, subagentPrompt, scratchpadAccess modes, scratchpadFiles, and preloaded skills", () => {
      const customAgent: Agent = {
        id: "agent-sql-1",
        userId: "user-1",
        name: "SQL Analyst",
        description: "SQL expert",
        prompt: "You are a PostgreSQL specialist.",
        subagentPrompt: "Always check EXPLAIN ANALYZE.",
        modelId: "gpt-4o",
        knowledgebaseIds: [],
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: {
          maxSteps: 15,
          scratchpadAccess: "read_only",
          isolateTools: true,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const readOnlyPrompt = constructSubagentPrompt({
        isSubagent: true,
        agentRole: "SQL Analyst",
        agent: customAgent,
        scratchpadAccess: "read_only",
        scratchpadFiles: ["notes/schema.md"],
        preloadedSkillInstructions: ["## Skill: sql-tuning\nUse indexes."],
      });

      expect(readOnlyPrompt).toContain("You are a PostgreSQL specialist.");
      expect(readOnlyPrompt).toContain("Always check EXPLAIN ANALYZE.");
      expect(readOnlyPrompt).toContain("read-only access to the shared scratchpad");
      expect(readOnlyPrompt).not.toContain("Use scratchpad_write");
      expect(readOnlyPrompt).toContain("notes/schema.md");
      expect(readOnlyPrompt).toContain("## Skill: sql-tuning");

      const nonePrompt = constructSubagentPrompt({
        isSubagent: true,
        agentRole: "SQL Analyst",
        agent: { ...customAgent, guardrails: { ...customAgent.guardrails, scratchpadAccess: "none" } },
        scratchpadAccess: "none",
      });

      expect(nonePrompt).not.toContain("scratchpad_write");
      expect(nonePrompt).not.toContain("scratchpad_read");
    });
  });

  describe("createSubagentDispatchTool", () => {
    const mockDefaultModel = { modelId: "gpt-4o-default" };
    const mockWorkerModel = { modelId: "claude-3-5-sonnet" };
    const mockTools = {
      scratchpad_write: { description: "write" },
      scratchpad_read: { description: "read" },
    };

    it("creates a tool with proper description and schema", () => {
      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
      });

      expect(dispatchTool.description).toContain("Delegates an isolated");
      expect(dispatchTool.inputSchema).toBeDefined();
    });

    it("executes successfully and streams ui chunks", async () => {
      const mockStreamAsyncIterator = async function* () {
        yield { id: "msg-1", role: "assistant", parts: [{ type: "text", text: "Working..." }] };
        yield { id: "msg-1", role: "assistant", parts: [{ type: "text", text: "STATUS: DONE - Finished." }] };
      };

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);
      vi.mocked(aiModule.toUIMessageStream).mockReturnValue({} as any);

      const mockStream = vi.fn().mockResolvedValue({
        stream: {},
      });
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        this.config = config;
        this.stream = mockStream;
      });

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        customWorkerModel: mockWorkerModel,
        availableTools: mockTools,
      });

      const generator = dispatchTool.execute(
        {
          role: "researcher",
          taskBrief: "Analyze performance traces",
          inputData: "traces.json",
        },
        { abortSignal: undefined } as any,
      );

      const yielded: any[] = [];
      for await (const chunk of generator) {
        yielded.push(chunk);
      }

      expect(yielded).toHaveLength(2);
      expect(yielded[0].parts[0].text).toBe("Working...");
      expect(yielded[1].parts[0].text).toBe("STATUS: DONE - Finished.");
      expect(mockStream).toHaveBeenCalledWith({
        prompt: "TASK BRIEF:\nAnalyze performance traces\n\nINPUT DATA:\ntraces.json",
        abortSignal: undefined,
        timeout: { firstChunkMs: 180_000, stepMs: 260_000 },
      });
    });

    it("falls back to default model when customWorkerModel is not provided", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: "plain-model-string",
        availableTools: mockTools,
      });

      const generator = dispatchTool.execute(
        {
          role: "worker",
          taskBrief: "Simple task",
        },
        { abortSignal: undefined } as any,
      );

      for await (const _ of generator) {
        // exhaust
      }

      expect(capturedConfig.model).toBe("plain-model-string");
      expect(capturedConfig.instructions).toContain("Role: Worker (builtin:worker)");
    });

    it("binds scratchpad tools with the worker role when scratchpadContext is provided", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: {
          scratchpad_write: { description: "orchestrator-write" },
        },
        scratchpadContext: {
          chatId: "chat-attr-1",
          messageId: "msg-attr-1",
        },
      });

      const generator = dispatchTool.execute(
        {
          role: "researcher",
          taskBrief: "Research role attribution",
        },
        { abortSignal: undefined } as any,
      );

      for await (const _ of generator) {
        // exhaust
      }

      expect(registerScratchpadTools).toHaveBeenCalledWith({
        chatId: "chat-attr-1",
        messageId: "msg-attr-1",
        workerRole: "researcher",
        scratchpadAccess: "read_write",
      });
      expect(capturedConfig.tools).toHaveProperty("scratchpad_write");
      expect(capturedConfig.tools.scratchpad_write.workerRole).toBe("researcher");
    });

    it("resolves custom allowedSubagents by id or name, enforces guardrails, modelId, and isolateTools", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [{ type: "text", text: "STATUS: DONE" }] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const customAgent: Agent = {
        id: "11111111-1111-4111-8111-111111111111",
        userId: "user-1",
        name: "Data Analyst",
        description: "Analyzes CSVs",
        prompt: "You analyze data.",
        subagentPrompt: "Keep answers tabular.",
        modelId: "custom-model-id",
        knowledgebaseIds: ["kb-1"],
        tools: ["search_knowledge_base"],
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: {
          maxSteps: 22,
          scratchpadAccess: "read_only",
          isolateTools: true,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const resolveModelById = vi.fn((id: string) => ({ modelId: `resolved:${id}` }));
      const buildIsolatedTools = vi.fn(async () => ({
        search_knowledge_base: { description: "isolated-kb" },
        delegate_task: { description: "should-be-stripped" },
      }));
      const buildKnowledgebaseTools = vi.fn(async (kbIds: string[]) => ({
        search_knowledge_base: { description: `kb:${kbIds.join(",")}` },
      }));

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: {
          search_knowledge_base: { description: "parent-kb" },
          other_tool: { description: "parent-other" },
        },
        allowedSubagents: [BUILT_IN_AGENTS[0], customAgent],
        resolveModelById,
        buildIsolatedTools,
        buildKnowledgebaseTools,
        scratchpadContext: {
          chatId: "chat-iso-1",
          messageId: "msg-iso-1",
        },
      });

      const generator = dispatchTool.execute(
        {
          agent: "Data Analyst",
          taskBrief: "Analyze dataset",
        },
        { abortSignal: undefined } as any,
      );

      for await (const _ of generator) {
        // exhaust
      }

      expect(resolveModelById).toHaveBeenCalledWith("custom-model-id");
      expect(capturedConfig.model).toEqual({ modelId: "resolved:custom-model-id" });
      expect(aiModule.isStepCount).toHaveBeenCalledWith(22);
      expect(buildIsolatedTools).toHaveBeenCalledWith(customAgent);
      expect(capturedConfig.tools).toHaveProperty("search_knowledge_base");
      expect(capturedConfig.tools).not.toHaveProperty("delegate_task");
      expect(capturedConfig.tools).not.toHaveProperty("other_tool");
      expect(registerScratchpadTools).toHaveBeenCalledWith({
        chatId: "chat-iso-1",
        messageId: "msg-iso-1",
        workerRole: "Data Analyst",
        scratchpadAccess: "read_only",
      });
      expect(capturedConfig.instructions).toContain("You analyze data.");
      expect(capturedConfig.instructions).toContain("Keep answers tabular.");

      customAgent.reasoningEffort = "high";
      for await (const _ of dispatchTool.execute(
        { agent: "Data Analyst", taskBrief: "Analyze again" },
        { abortSignal: undefined } as any,
      )) {
        // exhaust
      }
      expect(resolveModelById).toHaveBeenCalledWith("custom-model-id", "high");
    });

    it("filters availableTools by targetAgent.tools when isolateTools is true and buildIsolatedTools is omitted", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const customAgent: Agent = {
        id: "22222222-2222-4222-8222-222222222222",
        userId: "user-1",
        name: "Focused Worker",
        description: "Uses only allowed tools",
        prompt: "Focused prompt",
        subagentPrompt: "",
        modelId: null,
        knowledgebaseIds: [],
        tools: [
          "internal:tool:search_knowledge_base",
          "srv1:tool:fetch_data",
          "srv1:tool:",
          "custom_raw_tool",
        ],
        skillMode: "none",
        skillIds: [],
        promptMode: "none",
        promptIds: [],
        subagentIds: [],
        guardrails: {
          ...DEFAULT_AGENT_GUARDRAILS,
          maxSteps: 5,
          scratchpadAccess: "none",
          isolateTools: true,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: {
          search_knowledge_base: { description: "kb" },
          fetch_data: { description: "mcp" },
          custom_raw_tool: { description: "raw" },
          save_memory: { description: "memory" },
        },
        allowedSubagents: [customAgent],
      });

      const generator = dispatchTool.execute(
        {
          agent: "22222222-2222-4222-8222-222222222222",
          taskBrief: "Run focused task",
        },
        { abortSignal: undefined } as any,
      );

      for await (const _ of generator) {
        // exhaust
      }

      expect(capturedConfig.tools).toHaveProperty("search_knowledge_base");
      expect(capturedConfig.tools).toHaveProperty("fetch_data");
      expect(capturedConfig.tools).toHaveProperty("custom_raw_tool");
      expect(capturedConfig.tools).not.toHaveProperty("save_memory");
    });

    it("resolves builtin: prefix in agent parameter and falls back to defaultModel when resolveModelById is omitted", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const customWithModel = {
        ...BUILT_IN_AGENTS[0],
        modelId: "some-model-id",
      };

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
        allowedSubagents: [customWithModel],
      });

      for await (const _ of dispatchTool.execute(
        {
          agent: "builtin:researcher",
          taskBrief: "Research with builtin prefix",
        },
        { abortSignal: undefined } as any,
      )) {
        // exhaust
      }

      expect(capturedConfig.model).toBe(mockDefaultModel);
    });

    it("falls back to roleAlias in resolveTargetAgent when agentIdentifier does not match and matches sanitised tool names in filterToolsForAgent", async () => {
      const resolved = resolveTargetAgent(
        [BUILT_IN_AGENTS[0]],
        "non-existent-agent-id",
        "researcher",
      );
      expect(resolved?.id).toBe("builtin:researcher");

      const filtered = filterToolsForAgent(
        {
          mcp_server_search: { description: "sanitised mcp tool" },
          unselected_tool: { description: "other" },
        },
        ["srv1:tool:mcp.server:search"],
        ["kb-1"],
      );
      expect(filtered).toHaveProperty("mcp_server_search");
      expect(filtered).not.toHaveProperty("unselected_tool");
    });

    it("awaits async resolveModelById and lists available subagents in agent inputSchema description", async () => {
      let capturedConfig: any;
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        capturedConfig = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      const mockStreamAsyncIterator = async function* () {
        yield { id: "m-1", role: "assistant", parts: [] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const customWithModel: Agent = {
        ...BUILT_IN_AGENTS[0],
        id: "custom-async-1",
        name: "Async Researcher",
        modelId: "async-model-1",
      };

      const asyncResolveModel = vi.fn(async (id: string) => ({
        modelId: `awaited:${id}`,
      }));

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
        allowedSubagents: [customWithModel],
        resolveModelById: asyncResolveModel,
      });

      const shape = (dispatchTool.inputSchema as any).shape;
      expect(shape.agent.description).toContain(
        'Available subagents: Async Researcher (id: "custom-async-1")',
      );
      expect(shape.role.description).toContain(
        "for custom subagents, pass their ID or name in 'agent'",
      );

      for await (const _ of dispatchTool.execute(
        {
          agent: "custom-async-1",
          taskBrief: "Test async model resolution",
        },
        { abortSignal: undefined } as any,
      )) {
        // exhaust
      }

      expect(asyncResolveModel).toHaveBeenCalledWith("async-model-1");
      expect(capturedConfig.model).toEqual({ modelId: "awaited:async-model-1" });
    });

    it("returns STATUS: BLOCKED when requested agent is not in allowedSubagents or missing", async () => {
      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
        allowedSubagents: [BUILT_IN_AGENTS[0]],
      });

      const unlinkedChunks: any[] = [];
      for await (const chunk of dispatchTool.execute(
        {
          agent: "non-existent-agent",
          taskBrief: "Do something",
        },
        { abortSignal: undefined } as any,
      )) {
        unlinkedChunks.push(chunk);
      }

      expect(unlinkedChunks).toHaveLength(1);
      expect(unlinkedChunks[0].parts[0].text).toContain("STATUS: BLOCKED");
      expect(unlinkedChunks[0].parts[0].text).toContain("builtin:researcher");

      const emptyChunks: any[] = [];
      for await (const chunk of dispatchTool.execute(
        {
          taskBrief: "Do something without agent",
        },
        { abortSignal: undefined } as any,
      )) {
        emptyChunks.push(chunk);
      }

      expect(emptyChunks).toHaveLength(1);
      expect(emptyChunks[0].parts[0].text).toContain("STATUS: BLOCKED");

      const emptyAllowedTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
        allowedSubagents: [],
      });

      const roleBlockedChunks: any[] = [];
      for await (const chunk of emptyAllowedTool.execute(
        {
          role: "planner",
          taskBrief: "Plan with no allowed subagents",
        },
        { abortSignal: undefined } as any,
      )) {
        roleBlockedChunks.push(chunk);
      }

      expect(roleBlockedChunks).toHaveLength(1);
      expect(roleBlockedChunks[0].parts[0].text).toContain("planner");
      expect(roleBlockedChunks[0].parts[0].text).toContain("Available subagents: none.");
    });

    it("throttles intermediate UI chunks to at least 150ms and emits the final chunk", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
        this.config = config;
        this.stream = vi.fn().mockResolvedValue({ stream: {} });
      });

      // 5 chunks emitted rapidly:
      // chunk 0 at t=0
      // chunk 1 at t=30
      // chunk 2 at t=60
      // chunk 3 at t=160
      // chunk 4 at t=180
      let currentTime = 0;
      const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => currentTime);

      const mockStreamAsyncIterator = async function* () {
        currentTime = 0;
        yield { id: "m-0", role: "assistant", parts: [{ type: "text", text: "chunk-0" }] };
        currentTime = 30;
        yield { id: "m-1", role: "assistant", parts: [{ type: "text", text: "chunk-1" }] };
        currentTime = 60;
        yield { id: "m-2", role: "assistant", parts: [{ type: "text", text: "chunk-2" }] };
        currentTime = 160;
        yield { id: "m-3", role: "assistant", parts: [{ type: "text", text: "chunk-3" }] };
        currentTime = 180;
        yield { id: "m-4", role: "assistant", parts: [{ type: "text", text: "chunk-4" }] };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
      });

      const generator = dispatchTool.execute(
        {
          role: "worker",
          taskBrief: "Stream throttle test",
        },
        { abortSignal: undefined } as any,
      );

      const yielded: any[] = [];
      for await (const chunk of generator) {
        yielded.push(chunk);
      }

      nowSpy.mockRestore();

      // chunk-0 yielded at t=0 (first chunk)
      // chunk-1 (t=30) throttled (<150ms)
      // chunk-2 (t=60) throttled (<150ms)
      // chunk-3 yielded at t=160 (160 - 0 >= 150)
      // chunk-4 (t=180) throttled, but then yielded as the final chunk after loop
      expect(yielded).toHaveLength(3);
      expect(yielded[0].parts[0].text).toBe("chunk-0");
      expect(yielded[1].parts[0].text).toBe("chunk-3");
      expect(yielded[2].parts[0].text).toBe("chunk-4");
    });

    it("catches worker errors and yields BLOCKED status message", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockRejectedValue(new Error("Worker connection timeout"));
      });

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
      });

      const generator = dispatchTool.execute(
        {
          role: "planner",
          taskBrief: "Plan architecture",
        },
        { abortSignal: undefined } as any,
      );

      const yielded: any[] = [];
      for await (const chunk of generator) {
        yielded.push(chunk);
      }

      expect(yielded).toHaveLength(1);
      expect(yielded[0].role).toBe("assistant");
      expect(yielded[0].parts[0].text).toContain("STATUS: BLOCKED - Worker execution failed: Worker connection timeout");
    });

    it("catches non-Error thrown objects and yields BLOCKED status message", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockRejectedValue("string failure");
      });

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
      });

      const generator = dispatchTool.execute(
        {
          role: "reviewer",
          taskBrief: "Review PR",
        },
        { abortSignal: undefined } as any,
      );

      const yielded: any[] = [];
      for await (const chunk of generator) {
        yielded.push(chunk);
      }

      expect(yielded).toHaveLength(1);
      expect(yielded[0].parts[0].text).toContain("STATUS: BLOCKED - Worker execution failed: Subagent worker failed");
    });

    it("attaches execution metadata (modelId, durationMs, stepCount, maxSteps, finishReason, usage) to the final yielded chunk", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({
            inputTokens: 120,
            outputTokens: 45,
            totalTokens: 165,
          }),
          finishReason: Promise.resolve("stop"),
          steps: Promise.resolve([{ stepType: "initial" }, { stepType: "tool-result" }]),
        });
      });

      const mockStreamAsyncIterator = async function* () {
        yield {
          id: "m-meta-1",
          role: "assistant",
          parts: [{ type: "text", text: "STATUS: DONE\n\nSummary." }],
        };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: { modelId: "gpt-4o-mini" },
        availableTools: mockTools,
      });

      const yielded: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Check metadata" },
        { abortSignal: undefined } as any,
      )) {
        yielded.push(chunk);
      }

      const finalChunk = yielded[yielded.length - 1];
      expect(finalChunk.metadata).toMatchObject({
        modelId: "gpt-4o-mini",
        stepCount: 2,
        maxSteps: 10,
        finishReason: "stop",
        usage: {
          promptTokens: 120,
          completionTokens: 45,
          totalTokens: 165,
        },
      });
      expect(typeof finalChunk.metadata.durationMs).toBe("number");
    });

    it("runs a tool-free fallback synthesis pass when worker finishes tool calls with no text output", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({ inputTokens: 80, outputTokens: 20, totalTokens: 100 }),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([{ stepType: "initial" }]),
          responseMessages: Promise.resolve([
            {
              role: "assistant",
              content: [{ type: "tool-call", toolCallId: "tc-1", toolName: "scratchpad_write", input: { filePath: "notes.md" } }],
            },
            {
              role: "tool",
              content: [{ type: "tool-result", toolCallId: "tc-1", toolName: "scratchpad_write", output: { type: "text", value: "Saved notes.md" } }],
            },
          ]),
        });
      });

      const mockStreamAsyncIterator = async function* () {
        yield {
          id: "m-synth-1",
          role: "assistant",
          parts: [
            {
              type: "tool-scratchpad_write",
              toolCallId: "tc-1",
              state: "output-available",
              input: { filePath: "notes.md" },
              output: { success: true, filePath: "notes.md" },
            },
          ],
        };
      };
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

      vi.mocked(aiModule.streamText).mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "STATUS: DONE\n\n" };
          yield {
            type: "text-delta",
            text: "Synthesized findings from scratchpad.",
          };
        })(),
        usage: Promise.resolve({ inputTokens: 40, outputTokens: 15, totalTokens: 55 }),
        finishReason: Promise.resolve("stop"),
      } as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: { modelId: "gpt-4o-mini" },
        availableTools: mockTools,
      });

      const yielded: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Research MCP" },
        { abortSignal: undefined } as any,
      )) {
        yielded.push(chunk);
      }

      expect(aiModule.streamText).toHaveBeenCalledTimes(1);
      const finalChunk = yielded[yielded.length - 1];
      const textParts = finalChunk.parts.filter((p: any) => p.type === "text");
      expect(textParts.map((p: any) => p.text).join("")).toContain(
        "STATUS: DONE\n\nSynthesized findings from scratchpad.",
      );
      expect(finalChunk.metadata?.usage?.totalTokens).toBe(155);
    });

    it("gracefully ignores rejected metadata promises from streamResult and synthResult", async () => {
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.reject(new Error("usage err")),
          finishReason: Promise.reject(new Error("finish err")),
          steps: Promise.reject(new Error("steps err")),
          responseMessages: Promise.reject(new Error("response err")),
        });
      });

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {
          yield {
            id: "m-rej-1",
            role: "assistant",
            parts: [{ type: "text", text: "STATUS: DONE" }],
          };
        })() as any,
      );

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: { modelId: "gpt-4o-mini" },
        availableTools: mockTools,
      });

      const yielded1: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Reject stream metadata" },
        { abortSignal: undefined } as any,
      )) {
        yielded1.push(chunk);
      }
      expect(yielded1[yielded1.length - 1].metadata).toMatchObject({
        modelId: "gpt-4o-mini",
        maxSteps: 10,
      });

      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({}),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([{ role: "assistant", content: [] }]),
        });
      });

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {
          yield { id: "m-rej-2", role: "assistant", parts: [] };
        })() as any,
      );

      vi.mocked(aiModule.streamText).mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "STATUS: DONE" };
        })(),
        usage: Promise.reject(new Error("synth usage err")),
        finishReason: Promise.reject(new Error("synth finish err")),
      } as any);

      const yielded2: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Reject synth metadata" },
        { abortSignal: undefined } as any,
      )) {
        yielded2.push(chunk);
      }
      expect(yielded2[yielded2.length - 1].metadata?.usage).toBeUndefined();
    });

    it("handles partial usage objects, empty synth stream, missing parts, existing chunk metadata, and empty stream", async () => {
      // Case 1: streamResult has promptTokens/completionTokens without totalTokens,
      // synthResult has undefined usage (covers mergeUsage !b and normalizeUsage promptTokens/completionTokens)
      // plus lastChunk has non-array parts, existing metadata, and whitespace-only synthText.
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({ promptTokens: 10, completionTokens: 5 }),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([{ role: "assistant", content: [] }]),
        });
      });

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {
          yield { id: "m-edge-1", role: "assistant", metadata: { existing: true } };
        })() as any,
      );

      vi.mocked(aiModule.streamText).mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "   " };
        })(),
        usage: Promise.resolve(undefined),
        finishReason: Promise.resolve(undefined),
      } as any);

      const dispatchTool = createSubagentDispatchTool({
        defaultModel: { modelId: "gpt-4o-mini" },
        availableTools: mockTools,
      });

      const yielded1: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Edge metadata 1" },
        { abortSignal: undefined } as any,
      )) {
        yielded1.push(chunk);
      }
      expect(yielded1[yielded1.length - 1].metadata).toMatchObject({
        existing: true,
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      });

      // Case 2: mergeUsage with sparse fields on both sides (covers ?? 0 fallbacks)
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({ completionTokens: 2 }),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([{ role: "assistant", content: [] }]),
        });
      });

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {
          yield { id: "m-edge-2", role: "assistant", parts: [] };
        })() as any,
      );

      vi.mocked(aiModule.streamText).mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "Done" };
        })(),
        usage: Promise.resolve({ promptTokens: 3 }),
        finishReason: Promise.resolve("stop"),
      } as any);

      const yielded2: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Edge metadata 2" },
        { abortSignal: undefined } as any,
      )) {
        yielded2.push(chunk);
      }
      expect(yielded2[yielded2.length - 1].metadata?.usage).toEqual({
        promptTokens: 3,
        completionTokens: 2,
        totalTokens: 0,
      });

      // Case 2b: mergeUsage with only totalTokens on both sides
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve({ totalTokens: 1 }),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([{ role: "assistant", content: [] }]),
        });
      });

      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {
          yield { id: "m-edge-2b", role: "assistant", parts: [] };
        })() as any,
      );

      vi.mocked(aiModule.streamText).mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "Done" };
        })(),
        usage: Promise.resolve({ totalTokens: 2 }),
        finishReason: Promise.resolve("stop"),
      } as any);

      const yielded2b: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Edge metadata 2b" },
        { abortSignal: undefined } as any,
      )) {
        yielded2b.push(chunk);
      }
      expect(yielded2b[yielded2b.length - 1].metadata?.usage).toEqual({
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 3,
      });

      // Case 3: Empty UIMessage stream (lastChunk is undefined)
      (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
        this.stream = vi.fn().mockResolvedValue({
          stream: {},
          usage: Promise.resolve(undefined),
          finishReason: Promise.resolve("stop"),
          steps: Promise.resolve([]),
        });
      });
      vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
        (async function* () {})() as any,
      );

      const yielded3: any[] = [];
      for await (const chunk of dispatchTool.execute(
        { role: "researcher", taskBrief: "Empty stream" },
        { abortSignal: undefined } as any,
      )) {
        yielded3.push(chunk);
      }
      expect(yielded3).toHaveLength(1);
      expect(yielded3[0]?.parts?.[0]?.text).toBe(
        "STATUS: BLOCKED - Subagent produced no output.",
      );
    });

    describe("toModelOutput", () => {
      const dispatchTool = createSubagentDispatchTool({
        defaultModel: mockDefaultModel,
        availableTools: mockTools,
      });

      it("handles string output directly", () => {
        const result = dispatchTool.toModelOutput({ output: "Direct text output" } as any);
        expect(result).toEqual({
          type: "text",
          value: "Direct text output",
        });
      });

      it("extracts last text part from UIMessage output", () => {
        const result = dispatchTool.toModelOutput({
          output: {
            parts: [
              { type: "step-start" },
              { type: "text", text: "First draft" },
              { type: "text", text: "STATUS: DONE - Final summary." },
            ],
          },
        } as any);

        expect(result).toEqual({
          type: "text",
          value: "STATUS: DONE - Final summary.",
        });
      });

      it("provides fallback text if output has no text parts", () => {
        const result = dispatchTool.toModelOutput({
          output: {
            parts: [{ type: "tool-call" }],
          },
        } as any);

        expect(result).toEqual({
          type: "text",
          value: "Subagent finished with no text output.",
        });
      });

      it("handles undefined or empty output gracefully", () => {
        const result = dispatchTool.toModelOutput({ output: null } as any);
        expect(result).toEqual({
          type: "text",
          value: "Subagent finished with no text output.",
        });
      });

      it("falls back to default message when object output has no known fields or parts", () => {
        const result = dispatchTool.toModelOutput({
          output: { unknownField: 123 },
        } as any);
        expect(result).toEqual({
          type: "text",
          value: "Subagent finished with no text output.",
        });
      });

      it("extracts summary from object with summary property", () => {
        const result = dispatchTool.toModelOutput({
          output: { summary: "Executive summary of findings." },
        } as any);
        expect(result).toEqual({
          type: "text",
          value: "Executive summary of findings.",
        });
      });

      it("extracts value from object with value property", () => {
        const result = dispatchTool.toModelOutput({
          output: { value: "Direct worker value output." },
        } as any);
        expect(result).toEqual({
          type: "text",
          value: "Direct worker value output.",
        });
      });

      it("extracts text from object with text property", () => {
        const result = dispatchTool.toModelOutput({
          output: { text: "Direct worker text output." },
        } as any);
        expect(result).toEqual({
          type: "text",
          value: "Direct worker text output.",
        });
      });

      it("joins multiple text parts when last part has no status prefix", () => {
        const result = dispatchTool.toModelOutput({
          output: {
            parts: [
              { type: "text", text: "Part 1 initial thoughts." },
              { type: "text", text: "Part 2 detailed observations." },
            ],
          },
        } as any);
        expect(result).toEqual({
          type: "text",
          value: "Part 1 initial thoughts.\n\nPart 2 detailed observations.",
        });
      });

      it("truncates output exceeding 8,000 characters with warning banner", () => {
        const longText = "A".repeat(8500);
        const result = dispatchTool.toModelOutput({
          output: longText,
        } as any);
        expect(result.value).toContain(
          "[... Output truncated to 8,000 characters for context efficiency. Full details are stored in the scratchpad.]",
        );
        expect(result.value.startsWith("A".repeat(8000))).toBe(true);
      });
    });

    describe("security and resolution regressions", () => {
      it("resolves explicit agent ID before falling back to case-insensitive name match", () => {
        const agentA = {
          ...BUILT_IN_AGENTS[0],
          id: "agent-a",
          name: "b",
        };
        const agentB = {
          ...BUILT_IN_AGENTS[1],
          id: "b",
          name: "Agent B",
        };
        const resolved = resolveTargetAgent([agentA, agentB], "b");
        expect(resolved?.id).toBe("b");
      });

      it("enforces server identity in filterToolsForAgent when toolIdentity maps are provided", () => {
        const pool = {
          search: { name: "srv2-search" },
          search_2: { name: "srv2-search-renamed" },
          other_tool: { name: "srv1-other" },
          search_knowledge_base: { name: "kb-tool" },
        };
        const toolIdentity = {
          toolServerIdMap: {
            search: "srv2",
            search_2: "srv2",
            other_tool: "srv1",
          },
          toolSourceMap: {
            search: "Server 2",
            search_2: "Server 2",
            other_tool: "Server 1",
          },
        };

        const filteredForSrv1 = filterToolsForAgent(
          pool,
          ["srv1:tool:search", "srv1:tool:other_tool"],
          [],
          toolIdentity,
        );
        expect(filteredForSrv1).not.toHaveProperty("search");
        expect(filteredForSrv1).not.toHaveProperty("search_2");
        expect(filteredForSrv1).toHaveProperty("other_tool");

        const filteredForSrv2 = filterToolsForAgent(
          pool,
          ["srv2:tool:search", "", "non_existent"],
          [],
          toolIdentity,
        );
        expect(filteredForSrv2).toHaveProperty("search");
        expect(filteredForSrv2).toHaveProperty("search_2");
        expect(filteredForSrv2).not.toHaveProperty("other_tool");
        expect(filteredForSrv2).not.toHaveProperty("search_knowledge_base");
      });

      it("strips inherited scratchpad tools when isolateTools is false and scratchpadAccess is none or read_only", async () => {
        let capturedConfig: any;
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
          capturedConfig = config;
          this.stream = vi.fn().mockResolvedValue({ stream: {} });
        });
        const mockStreamAsyncIterator = async function* () {
          yield { id: "m-1", role: "assistant", parts: [] };
        };
        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

        const readOnlyAgent: Agent = {
          id: "33333333-3333-4333-8333-333333333333",
          userId: "user-1",
          name: "Read Only Worker",
          description: "Cannot write scratchpad",
          prompt: "Prompt",
          subagentPrompt: "",
          modelId: null,
          knowledgebaseIds: [],
          tools: [],
          skillMode: "none",
          skillIds: [],
          promptMode: "none",
          promptIds: [],
          subagentIds: [],
          guardrails: {
            maxSteps: 5,
            scratchpadAccess: "none",
            isolateTools: false,
          },
          isBuiltIn: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        vi.mocked(registerScratchpadTools).mockReturnValueOnce({});

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: mockDefaultModel,
          availableTools: {
            scratchpad_write: { description: "parent-write" },
            scratchpad_read: { description: "parent-read" },
            scratchpad_list: { description: "parent-list" },
            safe_tool: { description: "parent-safe" },
          },
          allowedSubagents: [readOnlyAgent],
          scratchpadContext: { chatId: "c1", messageId: "m1" },
        });

        for await (const _ of dispatchTool.execute(
          { agent: readOnlyAgent.id, taskBrief: "Run safely" },
          { abortSignal: undefined } as any,
        )) {
          // exhaust
        }

        expect(capturedConfig.tools).toHaveProperty("safe_tool");
        expect(capturedConfig.tools).not.toHaveProperty("scratchpad_write");
        expect(capturedConfig.tools).not.toHaveProperty("scratchpad_read");
        expect(capturedConfig.tools).not.toHaveProperty("scratchpad_list");
      });

      it("applies wrapSubagentTools when provided", async () => {
        let capturedTools: any;
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
          capturedTools = config.tools;
          this.stream = vi.fn().mockResolvedValue({ stream: {} });
        });
        const mockStreamAsyncIterator = async function* () {
          yield { id: "m-1", role: "assistant", parts: [] };
        };
        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);

        const wrapSubagentTools = vi.fn((tools) => ({
          ...tools,
          wrapped_marker: { description: "wrapped" },
        }));

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: mockDefaultModel,
          availableTools: { safe_tool: { description: "parent-safe" } },
          wrapSubagentTools,
        });

        for await (const _ of dispatchTool.execute(
          { role: "researcher", taskBrief: "Check wrapper" },
          { abortSignal: undefined } as any,
        )) {
          // exhaust
        }

        expect(wrapSubagentTools).toHaveBeenCalledTimes(1);
        expect(capturedTools).toHaveProperty("wrapped_marker");
      });

      it("uses streamResult.responseMessages in fallback synthesis, filters blocked scratchpad tools, and rethrows on abortSignal.aborted", async () => {
        let capturedTools: any;
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any, config: any) {
          capturedTools = config.tools;
          this.stream = vi.fn().mockResolvedValue({
            stream: {},
            responseMessages: Promise.resolve([
              { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc-rm", toolName: "scratchpad_read", input: {} }] },
              { role: "tool", content: [{ type: "tool-result", toolCallId: "tc-rm", toolName: "scratchpad_read", output: { type: "text", value: "from-responseMessages" } }] },
            ]),
          });
        });
        const mockStreamAsyncIterator = async function* () {
          yield { id: "m-1", role: "assistant", parts: [{ type: "tool-scratchpad_read" }] };
        };
        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(mockStreamAsyncIterator() as any);
        (vi.mocked(aiModule.streamText) as any).mockReturnValue({
          stream: (async function* () {
            yield {
              type: "text-delta",
              text: "STATUS: DONE\n\nSynthesized from responseMessages",
            };
          })(),
          usage: Promise.resolve({}),
          finishReason: Promise.resolve("stop"),
        });

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: mockDefaultModel,
          availableTools: {},
          scratchpadContext: { chatId: "c1", messageId: "m1" },
          internalToolOverrides: { scratchpad_write: "block" },
        });

        const chunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Check responseMessages" },
          { abortSignal: undefined } as any,
        )) {
          chunks.push(c);
        }

        expect(capturedTools).not.toHaveProperty("scratchpad_write");
        expect(capturedTools).toHaveProperty("scratchpad_read");
        expect(vi.mocked(aiModule.streamText)).toHaveBeenCalledWith(
          expect.objectContaining({
            messages: expect.arrayContaining([
              expect.objectContaining({
                role: "tool",
                content: expect.arrayContaining([
                  expect.objectContaining({ toolCallId: "tc-rm" }),
                ]),
              }),
            ]),
          }),
        );

        const controller = new AbortController();
        controller.abort(new Error("Aborted"));
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockRejectedValue(new Error("Aborted"));
        });

        await expect(async () => {
          for await (const _ of dispatchTool.execute(
            { role: "researcher", taskBrief: "Aborted run" },
            { abortSignal: controller.signal } as any,
          )) {
            // exhaust
          }
        }).rejects.toThrow("Aborted");
      });

      it("injects preloaded skill sections from resolveSkillPromptSections into subagent instructions", async () => {
        let capturedInstructions = "";
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (
          this: any,
          config: any,
        ) {
          capturedInstructions = config.instructions;
          this.stream = vi.fn().mockResolvedValue({
            stream: (async function* () {
              yield { type: "text-delta", id: "1", delta: "STATUS: DONE" };
            })(),
            usage: Promise.resolve({ inputTokens: 1, outputTokens: 1 }),
            finishReason: Promise.resolve("stop"),
            steps: Promise.resolve([]),
            responseMessages: Promise.resolve([]),
          });
        });

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
          resolveSkillPromptSections: () => ["[SKILL: sql-expert]\nUse CTEs."],
        });

        for await (const _ of dispatchTool.execute(
          { role: "researcher", taskBrief: "Write query" },
          {} as any,
        )) {
          // exhaust
        }

        expect(capturedInstructions).toContain("[PRELOADED SKILLS]");
        expect(capturedInstructions).toContain("[SKILL: sql-expert]\nUse CTEs.");
      });

      it("does not inherit orchestrator load_skill when isolateTools is false and buildIsolatedTools omits load_skill", async () => {
        let capturedTools: Record<string, unknown> = {};
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (
          this: any,
          config: any,
        ) {
          capturedTools = config.tools;
          this.stream = vi.fn().mockResolvedValue({
            stream: (async function* () {
              yield { type: "text-delta", id: "1", delta: "STATUS: DONE" };
            })(),
            usage: Promise.resolve({ inputTokens: 1, outputTokens: 1 }),
            finishReason: Promise.resolve("stop"),
            steps: Promise.resolve([]),
            responseMessages: Promise.resolve([]),
          });
        });

        const nonIsolatedAgent = {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Non-Isolated Worker",
          description: "Inherits tools except orchestrator load_skill",
          prompt: "Work",
          modelId: null,
          reasoningEffort: null,
          tools: [],
          knowledgebaseIds: [],
          subagentIds: [],
          skillMode: "none" as const,
          skillIds: [],
          guardrails: {
            maxSteps: 5,
            scratchpadAccess: "none" as const,
            isolateTools: false,
          },
          isBuiltIn: false,
        };

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {
            safe_tool: { description: "shared tool" },
            load_skill: { description: "orchestrator-scoped load_skill" },
          },
          allowedSubagents: [nonIsolatedAgent as any],
          buildIsolatedTools: () => ({}),
        });

        for await (const _ of dispatchTool.execute(
          { agent: nonIsolatedAgent.id, taskBrief: "Run without skills" },
          {} as any,
        )) {
          // exhaust
        }

        expect(capturedTools).toHaveProperty("safe_tool");
        expect(capturedTools).not.toHaveProperty("load_skill");
      });

      it("passes terminateOnError: true to readUIMessageStream, yields STATUS: BLOCKED on error without fallback synthesis", async () => {
        const mockStream = vi.fn().mockResolvedValue({
          stream: (async function* () {
            yield { type: "error", errorText: "Rate limit" };
          })(),
          usage: Promise.resolve({ inputTokens: 1, outputTokens: 0 }),
          finishReason: Promise.resolve("error"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([
            { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc-1", toolName: "t", input: {} }] },
          ]),
        });
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = mockStream;
        });
        vi.mocked(aiModule.readUIMessageStream).mockImplementationOnce(function* () {
          throw new Error("Stream error: Rate limit");
        } as any);
        vi.mocked(aiModule.streamText).mockClear();

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
        });

        const chunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Error propagation" },
          {} as any,
        )) {
          chunks.push(c);
        }

        expect(vi.mocked(aiModule.readUIMessageStream)).toHaveBeenCalledWith(
          expect.objectContaining({ terminateOnError: true }),
        );
        expect(vi.mocked(aiModule.streamText)).not.toHaveBeenCalled();
        expect(chunks.at(-1)?.parts?.[0]?.text).toContain("STATUS: BLOCKED");
        expect(chunks.at(-1)?.parts?.[0]?.text).toContain("Stream error: Rate limit");
      });

      it("yields STATUS: BLOCKED when stream produces no output chunks and is not aborted", async () => {
        const mockStream = vi.fn().mockResolvedValue({
          stream: (async function* () {})(),
          usage: Promise.resolve({ inputTokens: 0, outputTokens: 0 }),
          finishReason: Promise.resolve("stop"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([]),
        });
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = mockStream;
        });
        vi.mocked(aiModule.readUIMessageStream).mockReturnValueOnce(
          (async function* () {})() as any,
        );

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
        });

        const chunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Empty output" },
          {} as any,
        )) {
          chunks.push(c);
        }

        expect(chunks).toHaveLength(1);
        expect(chunks[0]?.parts?.[0]?.text).toBe(
          "STATUS: BLOCKED - Subagent produced no output.",
        );
      });

      it("passes reasoning-safe timeout { firstChunkMs: 180_000, stepMs: 260_000 } to worker stream and fallback synthesis", async () => {
        const mockStream = vi.fn().mockResolvedValue({
          stream: (async function* () {})(),
          usage: Promise.resolve({ inputTokens: 10, outputTokens: 2 }),
          finishReason: Promise.resolve("tool-calls"),
          steps: Promise.resolve([]),
          responseMessages: Promise.resolve([
            { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc-1", toolName: "t", input: {} }] },
          ]),
        });
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = mockStream;
        });
        vi.mocked(aiModule.readUIMessageStream).mockReturnValueOnce(
          (async function* () {
            yield { id: "u1", role: "assistant", parts: [] };
          })() as any,
        );
        vi.mocked(aiModule.streamText).mockClear();
        vi.mocked(aiModule.streamText).mockReturnValueOnce({
          stream: (async function* () {
            yield { type: "text-delta", text: "STATUS: DONE" };
          })(),
          usage: Promise.resolve({ inputTokens: 5, outputTokens: 5 }),
          finishReason: Promise.resolve("stop"),
        } as any);

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
        });

        const chunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Timeout check" },
          {} as any,
        )) {
          chunks.push(c);
        }

        const workerStreamArgs = mockStream.mock.calls[0]?.[0];
        expect(workerStreamArgs?.timeout).toEqual({
          firstChunkMs: 180_000,
          stepMs: 260_000,
        });
        expect(workerStreamArgs?.timeout).not.toHaveProperty("totalMs");
        expect(workerStreamArgs?.timeout).not.toHaveProperty("toolMs");

        const synthArgs = vi.mocked(aiModule.streamText).mock.calls[0]?.[0] as any;
        expect(synthArgs?.timeout).toEqual({
          firstChunkMs: 180_000,
          stepMs: 260_000,
        });
        expect(chunks.at(-1)?.metadata?.usage).toEqual({
          promptTokens: 15,
          completionTokens: 7,
          totalTokens: 22,
        });
      });

      it("caps concurrent delegate_task executions at 4 via semaphore and handles aborted waiters without leaking slots", async () => {
        let inFlight = 0;
        let peakInFlight = 0;
        const resolvers: Array<() => void> = [];

        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockImplementation(async () => {
            inFlight++;
            peakInFlight = Math.max(peakInFlight, inFlight);
            await new Promise<void>((resolve) => {
              resolvers.push(resolve);
            });
            inFlight--;
            return {
              stream: (async function* () {})(),
              usage: Promise.resolve({ inputTokens: 1, outputTokens: 1 }),
              finishReason: Promise.resolve("stop"),
              steps: Promise.resolve([]),
              responseMessages: Promise.resolve([]),
            };
          });
        });
        vi.mocked(aiModule.readUIMessageStream).mockImplementation(() =>
          (async function* () {
            yield { id: "u", role: "assistant", parts: [{ type: "text", text: "STATUS: DONE" }] };
          })() as any,
        );

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
        });

        const drain = async (signal?: AbortSignal) => {
          const out: any[] = [];
          for await (const c of dispatchTool.execute(
            { role: "researcher", taskBrief: "Concurrent" },
            { abortSignal: signal } as any,
          )) {
            out.push(c);
          }
          return out;
        };

        // Start 6 concurrent runs: 4 acquire immediately, 2 queue (one with an active abortSignal that gets granted)
        const activeSignalController = new AbortController();
        const runs = Array.from({ length: 6 }, (_, idx) =>
          drain(idx === 5 ? activeSignalController.signal : undefined),
        );

        await vi.waitFor(() => {
          expect(resolvers).toHaveLength(4);
        });
        expect(peakInFlight).toBe(4);

        // Queue a 7th run and abort it while waiting with non-Error reason
        const queuedAbort = new AbortController();
        const abortedQueuedRun = drain(queuedAbort.signal);
        queuedAbort.abort("string-queued-abort");
        await expect(abortedQueuedRun).rejects.toThrow("Subagent dispatch aborted");

        // Queue an 8th run and abort it while waiting with Error reason
        const queuedAbortErr = new AbortController();
        const abortedQueuedErrRun = drain(queuedAbortErr.signal);
        queuedAbortErr.abort(new Error("Queued Error abort"));
        await expect(abortedQueuedErrRun).rejects.toThrow("Queued Error abort");

        // Also test pre-aborted acquire with non-Error reason
        const preAborted = new AbortController();
        preAborted.abort("string-pre-abort");
        await expect(drain(preAborted.signal)).rejects.toThrow("Subagent dispatch aborted");

        // Release first 4
        for (let i = 0; i < 4; i++) resolvers[i]();
        await vi.waitFor(() => {
          expect(resolvers).toHaveLength(6);
        });
        expect(peakInFlight).toBe(4);

        // Release remaining 2
        resolvers[4]();
        resolvers[5]();
        const results = await Promise.all(runs);
        expect(results).toHaveLength(6);
        for (const res of results) {
          expect(res.at(-1)?.parts?.[0]?.text).toBe("STATUS: DONE");
        }
      });

      it("exits silently on empty stream when aborted mid-run and rethrows mid-stream errors when aborted", async () => {
        const midAbort = new AbortController();
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockImplementation(async () => {
            midAbort.abort(new Error("Mid-run abort"));
            return {
              stream: (async function* () {})(),
              usage: Promise.resolve(undefined),
              finishReason: Promise.resolve("stop"),
              steps: Promise.resolve([]),
              responseMessages: Promise.resolve([]),
            };
          });
        });
        vi.mocked(aiModule.readUIMessageStream).mockReturnValueOnce(
          (async function* () {})() as any,
        );

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: "mock-model" as any,
          availableTools: {},
        });

        const chunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Aborted empty stream" },
          { abortSignal: midAbort.signal } as any,
        )) {
          chunks.push(c);
        }
        expect(chunks).toHaveLength(0);

        const errAbort = new AbortController();
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockImplementation(async () => {
            errAbort.abort(new Error("Aborted during stream"));
            throw new Error("Aborted during stream");
          });
        });
        await expect(async () => {
          for await (const _ of dispatchTool.execute(
            { role: "researcher", taskBrief: "Aborted stream throw" },
            { abortSignal: errAbort.signal } as any,
          )) {
            // exhaust
          }
        }).rejects.toThrow("Aborted during stream");
      });

      it("forwards targetAgent.reasoningEffort when inheriting modelId and falls back if resolver returns undefined", async () => {
        const { createSubagentModelResolver } = await import(
          "@/lib/subagents/subagent-dispatch-helpers"
        );
        expect(createSubagentModelResolver).toBeTypeOf("function");

        const resolveModelById = vi
          .fn()
          .mockResolvedValueOnce({ modelId: "inherited-with-effort" })
          .mockResolvedValueOnce(undefined);

        let capturedModel: unknown;
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (
          this: any,
          opts: any,
        ) {
          capturedModel = opts.model;
          this.stream = vi.fn().mockResolvedValue({
            stream: (async function* () {})(),
            usage: Promise.resolve(undefined),
            finishReason: Promise.resolve("stop"),
            steps: Promise.resolve([]),
            responseMessages: Promise.resolve([]),
          });
        });
        vi.mocked(aiModule.readUIMessageStream).mockImplementation(() =>
          (async function* () {
            yield {
              id: "r1",
              role: "assistant",
              parts: [{ type: "text", text: "STATUS: DONE", state: "done" }],
            };
          })() as any,
        );

        const agentWithEffort: Agent = {
          id: "sub-effort",
          userId: "user-1",
          name: "Effort Worker",
          description: "",
          prompt: "",
          subagentPrompt: "",
          modelId: null,
          reasoningEffort: "high",
          tools: [],
          skillMode: "none",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          knowledgebaseIds: [],
          subagentIds: [],
          guardrails: DEFAULT_AGENT_GUARDRAILS,
          isBuiltIn: false,
          isOrchestrator: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: { modelId: "main-model" } as any,
          customWorkerModel: { modelId: "worker-model" } as any,
          availableTools: {},
          allowedSubagents: [agentWithEffort],
          resolveModelById,
        });

        for await (const _ of dispatchTool.execute(
          { agent: "sub-effort", taskBrief: "Use inherited effort" },
          {} as any,
        )) {
          // exhaust
        }
        expect(resolveModelById).toHaveBeenCalledWith("worker-model", "high");
        expect(capturedModel).toEqual({ modelId: "inherited-with-effort" });

        // Second call: resolveModelById returns undefined => falls back to customWorkerModel
        for await (const _ of dispatchTool.execute(
          { agent: "sub-effort", taskBrief: "Fallback" },
          {} as any,
        )) {
          // exhaust
        }
        expect(capturedModel).toEqual({ modelId: "worker-model" });
      });

      it("aborts queued semaphore waiter and handles synthesis error, non-text delta, and post-loop abort", async () => {
        let releaseFirst!: () => void;
        const firstGate = new Promise<void>((r) => {
          releaseFirst = r;
        });
        let callIdx = 0;

        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockImplementation(async () => {
            const idx = callIdx++;
            if (idx === 0) await firstGate;
            return {
              stream: {},
              usage: Promise.resolve({}),
              finishReason: Promise.resolve("stop"),
              steps: Promise.resolve([]),
              responseMessages: Promise.resolve([]),
            };
          });
        });

        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
          (async function* () {
            yield {
              id: "m-sem",
              role: "assistant",
              parts: [{ type: "text", text: "STATUS: DONE" }],
            };
          })() as any,
        );

        const dispatchTool = createSubagentDispatchTool({
          defaultModel: { modelId: "main-model" } as any,
          availableTools: mockTools,
          maxConcurrentSubagents: 1,
        });

        const firstGen = dispatchTool.execute(
          { role: "researcher", taskBrief: "Hold slot" },
          {} as any,
        );
        const firstPromise = (async () => {
          for await (const _ of firstGen) {
            // drain
          }
        })();

        const waiterController = new AbortController();
        const waiterGen = dispatchTool.execute(
          { role: "researcher", taskBrief: "Queued waiter" },
          { abortSignal: waiterController.signal } as any,
        );
        const waiterPromise = (async () => {
          for await (const _ of waiterGen) {
            // drain
          }
        })();
        const errWaiterController = new AbortController();
        const errWaiterGen = dispatchTool.execute(
          { role: "researcher", taskBrief: "Queued error waiter" },
          { abortSignal: errWaiterController.signal } as any,
        );
        const errWaiterPromise = (async () => {
          for await (const _ of errWaiterGen) {
            // drain
          }
        })();
        await Promise.resolve();
        waiterController.abort("non-error cancel");
        errWaiterController.abort(new Error("Waiter cancelled"));
        await expect(waiterPromise).rejects.toThrow("Subagent dispatch aborted");
        await expect(errWaiterPromise).rejects.toThrow("Waiter cancelled");
        releaseFirst();
        await firstPromise;

        // Synthesis stream error chunk
        (vi.mocked(aiModule.ToolLoopAgent) as any).mockImplementation(function (this: any) {
          this.stream = vi.fn().mockResolvedValue({
            stream: {},
            usage: Promise.resolve({}),
            finishReason: Promise.resolve("tool-calls"),
            steps: Promise.resolve([]),
            responseMessages: Promise.resolve([{ role: "assistant", content: [] }]),
          });
        });
        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
          (async function* () {
            yield { id: "m-synth-err", role: "assistant", parts: [] };
          })() as any,
        );
        vi.mocked(aiModule.streamText).mockReturnValue({
          stream: (async function* () {
            yield { type: "reasoning-delta", text: "thinking" };
            yield { type: "error", error: undefined };
          })(),
          usage: Promise.resolve(undefined),
          finishReason: Promise.resolve(undefined),
        } as any);

        const errChunks: any[] = [];
        for await (const c of dispatchTool.execute(
          { role: "researcher", taskBrief: "Synth error" },
          {} as any,
        )) {
          errChunks.push(c);
        }
        expect(JSON.stringify(errChunks[errChunks.length - 1])).toContain(
          "Subagent synthesis stream failed",
        );

        // Post-loop abort inside synthesis fallback
        const synthController = new AbortController();
        vi.mocked(aiModule.readUIMessageStream).mockReturnValue(
          (async function* () {
            yield { id: "m-synth-abort", role: "assistant", parts: [] };
          })() as any,
        );
        vi.mocked(aiModule.streamText).mockReturnValue({
          stream: (async function* () {
            yield { type: "text-delta", text: "partial" };
            synthController.abort();
          })(),
          usage: Promise.resolve(undefined),
          finishReason: Promise.resolve(undefined),
        } as any);

        await expect(
          (async () => {
            for await (const _ of dispatchTool.execute(
              { role: "researcher", taskBrief: "Synth abort" },
              { abortSignal: synthController.signal } as any,
            )) {
              // drain
            }
          })(),
        ).rejects.toThrow("Subagent synthesis aborted");
      });
    });
  });
});
