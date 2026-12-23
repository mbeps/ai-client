import { describe, expect, it, vi } from "vitest";
const mockUploadWorkflowRunInput = vi.hoisted(() => vi.fn());
vi.mock("@/actions/workflow-runs/upload-workflow-run-input", () => ({
  uploadWorkflowRunInput: mockUploadWorkflowRunInput,
}));

import {
  autoLayoutWorkflowNodes,
  buildWorkflowPayload,
  createAgentWorkflowNode,
  createDefaultWorkflowNode,
  hydrateWorkflowFormState,
  uploadWorkflowRunFiles,
} from "@/components/workflows/editor/workflow-editor-helpers";
import { MAX_SPREADSHEET_SIZE_BYTES } from "@/config/attachments";
import { ERROR_CODE } from "@/lib/error/error-code";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowNode,
} from "@/types/workflows/workflow";
import { variableNameField } from "@/schemas/workflows/workflow";
import type { Agent } from "@/types/agent/agent";

function makeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: "agent-1",
    userId: "user-1",
    name: "Research Assistant",
    description: "Finds and summarizes sources",
    prompt: "You are a researcher.",
    subagentPrompt: "",
    modelId: null,
    knowledgebaseIds: [],
    tools: [],
    skillMode: "dynamic",
    skillIds: [],
    promptMode: "all",
    promptIds: [],
    subagentIds: [],
    guardrails: {},
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("createAgentWorkflowNode", () => {
  it("creates an ai_step node bound to the agent with a valid sanitized variableName", () => {
    const agent = makeAgent({ id: "agent-research", name: "Research Assistant" });
    const node = createAgentWorkflowNode(agent, { x: 120, y: 240 }, []);

    expect(node.type).toBe("ai_step");
    expect(node.name).toBe("Research Assistant");
    expect(node.position).toEqual({ x: 120, y: 240 });
    expect(node.data).toMatchObject({
      kind: "ai_step",
      agentId: "agent-research",
      prompt: "",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
    });
    expect(variableNameField.safeParse(node.data.variableName).success).toBe(true);
    expect(node.data.variableName).toBe("research_assistant1");
  });

  it("increments variableName suffix when colliding with existing nodes", () => {
    const agent = makeAgent({ name: "Writer Bot" });
    const first = createAgentWorkflowNode(agent, { x: 0, y: 0 }, []);
    const second = createAgentWorkflowNode(agent, { x: 40, y: 40 }, [first]);

    expect(first.data.variableName).toBe("writer_bot1");
    expect(second.data.variableName).toBe("writer_bot2");
  });

  it("falls back to a valid identifier for numeric or symbol-only agent names", () => {
    const numericAgent = makeAgent({ name: "12345" });
    const symbolAgent = makeAgent({ name: "!!!" });
    const longAgent = makeAgent({ name: "a".repeat(100) });

    const existing: WorkflowNode[] = [
      createDefaultWorkflowNode("manual_trigger", { x: 0, y: 0 }, []),
    ];

    const n1 = createAgentWorkflowNode(numericAgent, { x: 0, y: 0 }, existing);
    const n2 = createAgentWorkflowNode(symbolAgent, { x: 0, y: 0 }, [...existing, n1]);
    const n3 = createAgentWorkflowNode(longAgent, { x: 0, y: 0 }, existing);

    expect(variableNameField.safeParse(n1.data.variableName).success).toBe(true);
    expect(variableNameField.safeParse(n2.data.variableName).success).toBe(true);
    expect(variableNameField.safeParse(n3.data.variableName).success).toBe(true);
    expect(n1.data.variableName).toBe("agent1");
    expect(n2.data.variableName).toBe("agent2");
  });

  it("creates a default render_ui node with unique variableName and safe defaults", () => {
    const first = createDefaultWorkflowNode("render_ui", { x: 10, y: 20 }, []);
    const second = createDefaultWorkflowNode("render_ui", { x: 30, y: 40 }, [
      first,
    ]);

    expect(first).toMatchObject({
      type: "render_ui",
      name: "Render UI",
      position: { x: 10, y: 20 },
      data: {
        kind: "render_ui",
        variableName: "ui1",
        templateName: "",
        stateBindings: [],
        waitForInput: false,
      },
    });
    expect(second.data.variableName).toBe("ui2");
  });
});

describe("buildWorkflowPayload", () => {
  it("emits null when description, globalContext, or modelId are cleared (SW-15)", () => {
    const payload = buildWorkflowPayload({
      name: "My Workflow",
      description: "   ",
      globalContext: "",
      modelId: "  ",
      reasoningEffort: "high",
      tools: new Set(["search"]),
      skillMode: "dynamic",
      skillIds: new Set(),
      knowledgeBaseIds: new Set(),
      subagentIds: [],
      requiresFileUpload: false,
      canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
      approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
      nodes: [],
      edges: [],
    });

    expect(payload.description).toBeNull();
    expect(payload.globalContext).toBeNull();
    expect(payload.modelId).toBeNull();
    expect(payload.reasoningEffort).toBeNull();
  });

  it("uploadWorkflowRunFiles rejects cumulative file batches exceeding 50 MB client-side", async () => {
    const oversizedA = new File(["a"], "a.csv", { type: "text/csv" });
    const oversizedB = new File(["b"], "b.csv", { type: "text/csv" });
    Object.defineProperty(oversizedA, "size", {
      value: MAX_SPREADSHEET_SIZE_BYTES / 2 + 1,
    });
    Object.defineProperty(oversizedB, "size", {
      value: MAX_SPREADSHEET_SIZE_BYTES / 2 + 1,
    });

    const res = await uploadWorkflowRunFiles([oversizedA, oversizedB]);
    expect(res).toEqual({
      ok: false,
      error: {
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: "Total input file size exceeds the 50 MB limit.",
      },
    });
  });

  it("creates all remaining default node types and auto-layouts nodes with valid and dangling edges", () => {
    const trigger = createDefaultWorkflowNode("manual_trigger", { x: 0, y: 0 }, []);
    const webhook = createDefaultWorkflowNode("webhook_trigger", { x: 0, y: 0 }, [trigger]);
    const schedule = createDefaultWorkflowNode("schedule_trigger", { x: 0, y: 0 }, [trigger, webhook]);
    const ai = createDefaultWorkflowNode("ai_step", { x: 0, y: 0 }, [trigger, webhook, schedule]);
    const cond = createDefaultWorkflowNode("if_condition", { x: 0, y: 0 }, [trigger, webhook, schedule, ai]);
    const loop = createDefaultWorkflowNode("loop", { x: 0, y: 0 }, [trigger, webhook, schedule, ai, cond]);
    const filter = createDefaultWorkflowNode("filter", { x: 0, y: 0 }, [trigger, webhook, schedule, ai, cond, loop]);
    const http = createDefaultWorkflowNode("http_request", { x: 0, y: 0 }, [trigger, webhook, schedule, ai, cond, loop, filter]);

    expect(webhook.data.kind).toBe("webhook_trigger");
    expect(schedule.data).toMatchObject({
      kind: "schedule_trigger",
      variableName: "schedule1",
      cronExpression: "0 9 * * *",
      timezone: "UTC",
      enabled: true,
    });
    expect(ai.data.kind).toBe("ai_step");
    expect(cond.data.kind).toBe("if_condition");
    expect(loop.data.kind).toBe("loop");
    expect(filter.data.kind).toBe("filter");
    expect(http.data.kind).toBe("http_request");

    const laidOut = autoLayoutWorkflowNodes(
      [trigger, ai, cond],
      [
        { id: "e1", sourceNodeId: trigger.id, targetNodeId: ai.id },
        { id: "e2", sourceNodeId: ai.id, targetNodeId: cond.id },
        { id: "e3", sourceNodeId: "missing-src", targetNodeId: cond.id },
        { id: "e4", sourceNodeId: trigger.id, targetNodeId: "missing-dst" },
        { id: "e5", sourceNodeId: trigger.id, targetNodeId: cond.id },
      ],
    );
    expect(laidOut[0].position.x).toBe(80);
    expect(laidOut[1].position.x).toBe(420);
    expect(laidOut[2].position.x).toBe(760);
  });

  it("hydrateWorkflowFormState populates all setters with values and fallback defaults", () => {
    const makeSetters = () => ({
      setName: vi.fn(),
      setDescription: vi.fn(),
      setGlobalContext: vi.fn(),
      setModelId: vi.fn(),
      setReasoningEffort: vi.fn(),
      setTools: vi.fn(),
      setSkillMode: vi.fn(),
      setSkillIds: vi.fn(),
      setKnowledgeBaseIds: vi.fn(),
      setSubagentIds: vi.fn(),
      setRequiresFileUpload: vi.fn(),
      setCanvasConfig: vi.fn(),
      setApprovalConfig: vi.fn(),
      setWebhookSecret: vi.fn(),
      setNodes: vi.fn(),
      setEdges: vi.fn(),
    });

    const fullSetters = makeSetters();
    hydrateWorkflowFormState(
      {
        id: "wf-1",
        userId: "u-1",
        name: "Full Flow",
        description: "Desc",
        globalContext: "Ctx",
        modelId: "gpt-4o",
        reasoningEffort: "high",
        tools: ["search"],
        skillMode: "manual",
        skillIds: ["s1"],
        knowledgeBaseIds: ["kb1"],
        subagentIds: ["sub1"],
        requiresFileUpload: true,
        canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
        approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
        webhookSecret: "sec",
        nodes: [],
        edges: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      fullSetters,
    );
    expect(fullSetters.setName).toHaveBeenCalledWith("Full Flow");
    expect(fullSetters.setDescription).toHaveBeenCalledWith("Desc");
    expect(fullSetters.setReasoningEffort).toHaveBeenCalledWith("high");
    expect(fullSetters.setWebhookSecret).toHaveBeenCalledWith("sec");

    const emptySetters = makeSetters();
    hydrateWorkflowFormState(
      {
        id: "wf-2",
        userId: "u-1",
        name: "Empty Flow",
      } as unknown as Parameters<typeof hydrateWorkflowFormState>[0],
      emptySetters,
    );
    expect(emptySetters.setDescription).toHaveBeenCalledWith("");
    expect(emptySetters.setGlobalContext).toHaveBeenCalledWith("");
    expect(emptySetters.setModelId).toHaveBeenCalledWith("");
    expect(emptySetters.setReasoningEffort).toHaveBeenCalledWith(null);
    expect(emptySetters.setSkillMode).toHaveBeenCalledWith("dynamic");
    expect(emptySetters.setSubagentIds).toHaveBeenCalledWith([]);
    expect(emptySetters.setCanvasConfig).toHaveBeenCalledWith(
      DEFAULT_WORKFLOW_CANVAS_CONFIG,
    );
    expect(emptySetters.setApprovalConfig).toHaveBeenCalledWith(
      DEFAULT_WORKFLOW_APPROVAL_CONFIG,
    );
    expect(emptySetters.setWebhookSecret).toHaveBeenCalledWith(null);
    expect(emptySetters.setNodes).toHaveBeenCalledWith([]);
    expect(emptySetters.setEdges).toHaveBeenCalledWith([]);
  });

  it("buildWorkflowPayload keeps non-empty fields and uploadWorkflowRunFiles handles empty, success, and failure", async () => {
    const payload = buildWorkflowPayload({
      name: "My Workflow",
      description: "Desc",
      globalContext: "Ctx",
      modelId: "gpt-4o",
      reasoningEffort: "medium",
      tools: new Set(),
      skillMode: "dynamic",
      skillIds: new Set(),
      knowledgeBaseIds: new Set(),
      subagentIds: [],
      requiresFileUpload: true,
      canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
      approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
      nodes: [],
      edges: [],
    });
    expect(payload.description).toBe("Desc");
    expect(payload.globalContext).toBe("Ctx");
    expect(payload.modelId).toBe("gpt-4o");
    expect(payload.reasoningEffort).toBe("medium");

    expect(await uploadWorkflowRunFiles([])).toEqual({ ok: true, value: [] });

    const smallFile = new File(["hi"], "hi.txt", { type: "text/plain" });
    mockUploadWorkflowRunInput.mockResolvedValueOnce({
      ok: true,
      value: [{ id: "att-1" }],
    });
    expect(await uploadWorkflowRunFiles([smallFile])).toEqual({
      ok: true,
      value: ["att-1"],
    });

    mockUploadWorkflowRunInput.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Upload failed" },
    });
    expect(await uploadWorkflowRunFiles([smallFile])).toEqual({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Upload failed" },
    });
  });
});
