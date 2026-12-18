import { describe, expect, it, vi } from "vitest";
import { uploadWorkflowRunInput } from "@/actions/workflow-runs/upload-workflow-run-input";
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
  type WorkflowWithGraph,
} from "@/types/workflows/workflow";
import { variableNameField } from "@/schemas/workflows/workflow";
import type { Agent } from "@/types/agent/agent";

vi.mock("@/actions/workflow-runs/upload-workflow-run-input", () => ({
  uploadWorkflowRunInput: vi.fn(),
}));

it.each([
  ["webhook_trigger", "webhook1"],
  ["ai_step", "step1"],
  ["if_condition", "condition1"],
  ["loop", "loop1"],
  ["filter", "filter1"],
  ["http_request", "http1"],
] as const)(
  "creates a %s node with its own variable prefix",
  (type, variableName) => {
    const position = { x: 30, y: 40 };
    const node = createDefaultWorkflowNode(type, position, []);
    expect(node).toMatchObject({
      type,
      position,
      data: { kind: type, variableName },
    });
  },
);

it("lays out forks and joins without overlapping nodes or following dangling edges", () => {
  const nodes = ["start", "left", "right", "join"].map((id) => ({
    ...createDefaultWorkflowNode("manual_trigger", { x: 0, y: 0 }, []),
    id,
  }));
  const edges = [
    ["start", "left"],
    ["start", "right"],
    ["left", "join"],
    ["right", "join"],
    ["missing", "start"],
    ["join", "missing"],
  ].map(([sourceNodeId, targetNodeId], index) => ({
    id: String(index),
    sourceNodeId,
    targetNodeId,
    sourceHandle: "main",
    targetHandle: "main",
  }));
  const [start, left, right, join] = autoLayoutWorkflowNodes(nodes, edges);
  expect(start.position.x).toBeLessThan(left.position.x);
  expect(left.position.x).toBe(right.position.x);
  expect(left.position.y).not.toBe(right.position.y);
  expect(join.position.x).toBeGreaterThan(right.position.x);
  expect(nodes[0].position).toEqual({ x: 0, y: 0 });
});

it("hydrates defaults for missing fields and retains explicit workflow settings", () => {
  const setters = {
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
  };
  hydrateWorkflowFormState({ name: "Legacy" } as WorkflowWithGraph, setters);
  expect(setters.setName).toHaveBeenCalledWith("Legacy");
  expect(setters.setNodes).toHaveBeenCalledWith([]);
  expect(setters.setDescription).toHaveBeenCalledWith("");
  expect(setters.setSkillMode).toHaveBeenCalledWith("dynamic");
  expect(setters.setCanvasConfig).toHaveBeenCalledWith(
    DEFAULT_WORKFLOW_CANVAS_CONFIG,
  );
  expect(setters.setApprovalConfig).toHaveBeenCalledWith(
    DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  );
  expect(setters.setRequiresFileUpload).toHaveBeenCalledWith(false);

  hydrateWorkflowFormState(
    {
      name: "Configured",
      description: "Summary",
      globalContext: "Context",
      modelId: "model",
      reasoningEffort: "high",
      tools: ["tool"],
      skillMode: "specific",
      skillIds: ["skill"],
      knowledgeBaseIds: ["kb"],
      subagentIds: ["agent"],
      requiresFileUpload: true,
      webhookSecret: "test-secret",
      canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
      approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
      nodes: [],
      edges: [],
    } as WorkflowWithGraph,
    setters,
  );
  expect(setters.setReasoningEffort).toHaveBeenLastCalledWith("high");
  expect(setters.setTools).toHaveBeenLastCalledWith(new Set(["tool"]));
  expect(setters.setKnowledgeBaseIds).toHaveBeenLastCalledWith(new Set(["kb"]));
  expect(setters.setWebhookSecret).toHaveBeenLastCalledWith("test-secret");
  expect(setters.setRequiresFileUpload).toHaveBeenLastCalledWith(true);
});

it("skips empty uploads and returns attachment IDs or the upload failure", async () => {
  const upload = vi.mocked(uploadWorkflowRunInput);
  expect(await uploadWorkflowRunFiles([])).toEqual({ ok: true, value: [] });
  expect(upload).not.toHaveBeenCalled();
  const file = new File(["name,value"], "input.csv");
  upload.mockResolvedValueOnce({
    ok: true,
    value: [{ id: "attachment" }],
  } as Awaited<ReturnType<typeof uploadWorkflowRunInput>>);
  expect(await uploadWorkflowRunFiles([file])).toEqual({
    ok: true,
    value: ["attachment"],
  });
  expect(upload.mock.calls[0][0].getAll("files")).toEqual([file]);
  const error = {
    code: ERROR_CODE.INTERNAL,
    message: "Upload unavailable",
  } as const;
  upload.mockResolvedValueOnce({ ok: false, error });
  expect(await uploadWorkflowRunFiles([file])).toEqual({ ok: false, error });
});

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
});
