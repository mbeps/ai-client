import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeNodeWithGates,
  resolveNodeReviewGate,
} from "@/lib/workflows/workflow-run-gates";
import { executeSingleWorkflowNode } from "@/lib/workflows/workflow-run-helpers";
import type { Agent } from "@/types/agent/agent";
import type { WorkflowNode } from "@/types/workflows/workflow";

const mockSelectFromWhere = vi.fn();
const mockSelectFrom = vi.fn(() => ({ where: mockSelectFromWhere }));
const mockSelect = vi.fn(() => ({ from: mockSelectFrom }));

const mockUpdateReturning = vi.fn();
const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }));
const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
const mockUpdate = vi.fn(() => ({ set: mockUpdateSet }));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: (...args: unknown[]) => mockSelect(...args),
    update: (...args: unknown[]) => mockUpdate(...args),
  },
}));

const mockResolveLinkedSubagents = vi.fn();
vi.mock("@/lib/agents/resolve-linked-subagents", () => ({
  resolveLinkedSubagents: (...args: unknown[]) =>
    mockResolveLinkedSubagents(...args),
}));

const mockLoadWorkflowContext = vi.fn();
vi.mock("@/lib/workflows/load-workflow-context", () => ({
  loadWorkflowContext: (...args: unknown[]) => mockLoadWorkflowContext(...args),
}));

const mockExecuteAiStepNode = vi.fn();
vi.mock("@/lib/workflows/execute-ai-step-node", () => ({
  executeAiStepNode: (...args: unknown[]) => mockExecuteAiStepNode(...args),
}));

vi.mock("@/lib/workflows/build-file-context", () => ({
  buildFileContext: vi.fn().mockResolvedValue({ attachmentRows: [] }),
}));

const mockExecuteFilterNode = vi.fn();
vi.mock("@/lib/workflows/execute-filter-node", () => ({
  executeFilterNode: (...args: unknown[]) => mockExecuteFilterNode(...args),
}));

const mockExecuteHttpRequestNode = vi.fn();
vi.mock("@/lib/workflows/execute-http-node", () => ({
  executeHttpRequestNode: (...args: unknown[]) =>
    mockExecuteHttpRequestNode(...args),
}));

const mockExecuteRenderUiNode = vi.fn();
vi.mock("@/lib/workflows/execute-render-ui-node", () => ({
  executeRenderUiNode: (...args: unknown[]) => mockExecuteRenderUiNode(...args),
}));

const mockResolveProvider = vi.fn();
vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: (...args: unknown[]) => mockResolveProvider(...args),
}));

const mockResolveDefaultChatProvider = vi.fn();
vi.mock("@/lib/chat/resolve-default-chat-provider", () => ({
  resolveDefaultChatProvider: (...args: unknown[]) =>
    mockResolveDefaultChatProvider(...args),
}));

const baseWorkflowRow = {
  id: "wf-1",
  name: "Test Workflow",
  description: null,
  modelId: "wf-model",
  reasoningEffort: "low" as const,
  knowledgeBaseIds: ["wf-kb"],
  globalContext: null,
  tools: ["Internal:tool:search_web"],
  requiresFileUpload: false,
  skillMode: "dynamic" as const,
  skillIds: [],
  subagentIds: [],
  canvasConfig: {
    enabled: true,
    allowedTypes: ["markdown" as const],
    defaultType: "any" as const,
  },
  approvalConfig: {
    defaultReviewGate: "none" as const,
    toolApprovalMode: "auto" as const,
    autoApprovedTools: [],
  },
};

const baseAgent: Agent = {
  id: "agent-1",
  userId: "user-1",
  name: "SQL Auditor",
  description: "Audits SQL",
  prompt: "You are a strict SQL auditor.",
  subagentPrompt: "",
  modelId: "agent-model",
  reasoningEffort: "high",
  knowledgebaseIds: ["agent-kb"],
  tools: ["srv-1:tool:run_query"],
  skillMode: "specific",
  skillIds: ["agent-skill-1"],
  promptMode: "all",
  promptIds: [],
  subagentIds: ["sub-agent-1"],
  guardrails: {
    maxSteps: 10,
    maxToolCalls: 20,
    allowSubagentDelegation: true,
  },
  isBuiltIn: false,
  isOrchestrator: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function makeAiNode(overrides?: Partial<WorkflowNode["data"]>): WorkflowNode {
  return {
    id: "node-1",
    type: "ai_step",
    name: "Audit Step",
    position: { x: 0, y: 0 },
    data: {
      kind: "ai_step",
      variableName: "auditStep",
      prompt: "Check query",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
      ...overrides,
    } as WorkflowNode["data"],
  };
}

describe("executeSingleWorkflowNode — agent persona & overrides", () => {
  const mockCleanup = vi.fn().mockResolvedValue(undefined);
  const emit = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFromWhere.mockResolvedValue([{ id: "run-1", status: "running" }]);
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);
    mockLoadWorkflowContext.mockResolvedValue({
      allServers: [{ id: "srv-1", name: "PostgresMCP" }],
      resolvedProvider: { modelId: "agent-model", sdkProvider: {} },
      kbContext: "",
      availableSkills: [],
      selectedSkills: [],
      linkedSubagents: [],
      mcpTools: {},
      toolSourceMap: {},
      mcpCleanup: mockCleanup,
    });
    mockExecuteAiStepNode.mockResolvedValue({
      status: "completed",
      summary: "Done",
      artifact: null,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
  });

  it("resolves linked agent, passes persona prompt and agent defaults to context and executor", async () => {
    mockResolveLinkedSubagents.mockResolvedValueOnce([baseAgent]);

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode({ agentId: "agent-1" }),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome.status).toBe("completed");
    expect(mockResolveLinkedSubagents).toHaveBeenCalledWith(
      "user-1",
      ["agent-1"],
      { allowUnlinkable: true },
    );
    expect(mockLoadWorkflowContext).toHaveBeenCalledWith(
      expect.objectContaining({
        modelOverride: "agent-model",
        nodeOverride: expect.objectContaining({
          agentId: "agent-1",
          reasoningEffort: "high",
          knowledgeBaseIds: ["agent-kb"],
          skillMode: "specific",
          skillIds: ["agent-skill-1"],
          subagentIds: ["sub-agent-1"],
        }),
      }),
    );
    expect(mockExecuteAiStepNode).toHaveBeenCalledWith(
      expect.objectContaining({
        agentPersonaPrompt: "You are a strict SQL auditor.",
        effectiveTools: ["srv-1:tool:run_query"],
        data: expect.objectContaining({
          mcpServerIds: ["srv-1"],
          subagentIds: ["sub-agent-1"],
        }),
      }),
    );
    expect(mockCleanup).toHaveBeenCalledTimes(1);
  });

  it("lets explicit node overrides win over linked agent defaults", async () => {
    mockResolveLinkedSubagents.mockResolvedValueOnce([baseAgent]);

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode({
        agentId: "agent-1",
        modelId: "node-model",
        reasoningEffort: "medium",
        knowledgeBaseIds: ["node-kb"],
        skillMode: "none",
        toolIds: ["srv-2:tool:custom"],
        mcpServerIds: ["srv-2"],
        subagentIds: ["node-sub-1"],
      }),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome.status).toBe("completed");
    expect(mockLoadWorkflowContext).toHaveBeenCalledWith(
      expect.objectContaining({
        modelOverride: "node-model",
        nodeOverride: expect.objectContaining({
          agentId: "agent-1",
          reasoningEffort: "medium",
          knowledgeBaseIds: ["node-kb"],
          skillMode: "none",
          skillIds: [],
          subagentIds: ["node-sub-1"],
        }),
      }),
    );
    expect(mockExecuteAiStepNode).toHaveBeenCalledWith(
      expect.objectContaining({
        agentPersonaPrompt: "You are a strict SQL auditor.",
        effectiveTools: ["srv-2:tool:custom"],
        data: expect.objectContaining({
          mcpServerIds: ["srv-2"],
          subagentIds: ["node-sub-1"],
        }),
      }),
    );
  });

  it("fails node cleanly with descriptive error without invoking LLM when linked agent is deleted", async () => {
    mockResolveLinkedSubagents.mockResolvedValueOnce([]);

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode({ agentId: "deleted-agent-99" }),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome).toEqual({ status: "failed" });
    expect(mockLoadWorkflowContext).not.toHaveBeenCalled();
    expect(mockExecuteAiStepNode).not.toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        currentNodeId: "node-1",
        errorMessage: expect.stringContaining("deleted-agent-99"),
      }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        nodeId: "node-1",
        message: expect.stringContaining("deleted-agent-99"),
      }),
    );
  });

  it("executes filter node in deterministic mode and returns filterSummary", async () => {
    mockExecuteFilterNode.mockResolvedValueOnce({
      items: [{ id: 1 }],
      excluded: [{ id: 2 }],
      count: 1,
      totalCount: 2,
      reasoning: "Matched 1 of 2",
      activeHandles: ["main"],
    });

    const filterNode: WorkflowNode = {
      id: "filter-1",
      type: "filter",
      name: "Filter Items",
      position: { x: 0, y: 0 },
      data: {
        kind: "filter",
        variableName: "filtered",
        itemsTemplate: "{{items}}",
        evaluationMode: "deterministic",
        logic: "and",
        rules: [],
        continueWhenEmpty: true,
      },
    };

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: filterNode,
      stepIndex: 0,
      allNodes: [filterNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { items: [{ id: 1 }, { id: 2 }] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome.status).toBe("completed");
    if (outcome.status === "completed") {
      expect(outcome.activeHandles).toEqual(["main"]);
      expect(outcome.nodeState.filterSummary).toEqual({
        kept: 1,
        total: 2,
        reasoning: "Matched 1 of 2",
      });
    }
  });

  it("executes filter node in LLM mode with continueWhenEmpty: false", async () => {
    const fakeChatModel = { modelId: "filter-llm" };
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "filter-llm",
      sdkProvider: { chat: () => fakeChatModel },
    });
    mockExecuteFilterNode.mockResolvedValueOnce({
      items: [],
      excluded: [{ id: 1 }],
      count: 0,
      totalCount: 1,
      reasoning: "None matched",
      activeHandles: [],
    });

    const filterNode: WorkflowNode = {
      id: "filter-2",
      type: "filter",
      name: "LLM Filter",
      position: { x: 0, y: 0 },
      data: {
        kind: "filter",
        variableName: "filtered",
        itemsTemplate: "{{items}}",
        evaluationMode: "llm",
        logic: "and",
        rules: [],
        llmFilterPrompt: "Keep valid",
        continueWhenEmpty: false,
      },
    };

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: filterNode,
      stepIndex: 0,
      allNodes: [filterNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { items: [{ id: 1 }] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(mockExecuteFilterNode).toHaveBeenCalledWith(
      expect.objectContaining({ model: fakeChatModel }),
    );
    expect(outcome.status).toBe("completed");
    if (outcome.status === "completed") {
      expect(outcome.activeHandles).toEqual([]);
    }
  });

  it("fails cleanly when an unsupported node kind reaches single-node executor", async () => {
    const loopNode: WorkflowNode = {
      id: "loop-1",
      type: "loop",
      name: "Loop",
      position: { x: 0, y: 0 },
      data: {
        kind: "loop",
        variableName: "loop1",
        mode: "count",
        count: 2,
        maxIterations: 20,
      },
    };

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: loopNode,
      stepIndex: 0,
      allNodes: [loopNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome).toEqual({ status: "failed" });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        nodeId: "loop-1",
        message: expect.stringContaining('Unsupported node kind "loop"'),
      }),
    );
  });

  it("forwards stepIdPrefix to review and tool approval gates in executeNodeWithGates", async () => {
    let capturedGateId: string | undefined;
    const step = {
      run: vi.fn(async (id: string, fn: () => Promise<unknown>) => {
        const res = await fn();
        if (id.includes("pause-") && typeof res === "string") {
          capturedGateId = res;
        }
        return res;
      }),
      waitForEvent: vi.fn(async () => ({
        data: { nodeId: "node-1", gateId: capturedGateId, approved: true },
      })),
    };

    const res = await executeNodeWithGates({
      step,
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode({ requiresReview: true, reviewTiming: "before" }),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      dryRun: false,
      nodeStates: {},
      emit,
      stepIdPrefix: "loop-l1-iter-0-",
    });

    expect(res.status).toBe("completed");
    expect(step.run).toHaveBeenCalledWith(
      "loop-l1-iter-0-pause-before-review-node-1",
      expect.any(Function),
    );
    expect(step.waitForEvent).toHaveBeenCalledWith(
      "loop-l1-iter-0-wait-before-review-node-1",
      expect.any(Object),
    );
    expect(step.run).toHaveBeenCalledWith(
      "loop-l1-iter-0-node-node-1",
      expect.any(Function),
    );
    expect(step.run).toHaveBeenCalledWith(
      "loop-l1-iter-0-checkpoint-node-node-1",
      expect.any(Function),
    );
  });

  it("merges structuredOutput fields into contextEntry while filtering reserved keys", async () => {
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "Done",
      structuredOutput: { total: 99, text: "ignored-reserved" },
      artifact: null,
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome).toMatchObject({
      status: "completed",
      contextEntry: {
        total: 99,
        text: "Done",
        data: { total: 99, text: "ignored-reserved" },
      },
      nodeState: {
        structuredOutput: { total: 99, text: "ignored-reserved" },
      },
    });
  });

  it("threads uiSnapshots onto nodeState without polluting contextEntry", async () => {
    const snapshots = { hash1: '{"root":"card","elements":{}}' };
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "UI rendered",
      artifact: null,
      uiSnapshots: snapshots,
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome.status).toBe("completed");
    if (outcome.status === "completed") {
      expect(outcome.nodeState.uiSnapshots).toEqual(snapshots);
      expect(
        (outcome.contextEntry as Record<string, unknown>).uiSnapshots,
      ).toBeUndefined();
    }
  });

  it("restores and persists outcome.nodeState after post-execution review approval", async () => {
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "Final output",
      artifact: null,
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);

    const step = {
      run: vi.fn(async (_id: string, fn: () => unknown) => fn()),
      waitForEvent: vi.fn(async (_id: string, opts: { if: string }) => {
        const match = opts.if.match(/gateId == "([^"]+)"/);
        return {
          data: {
            runId: "run-1",
            nodeId: "node-1",
            gateId: match?.[1],
            approved: true,
          },
        };
      }),
    };
    const emit = vi.fn().mockResolvedValue(undefined);
    const nodeStates: Record<string, any> = {};

    const res = await executeNodeWithGates({
      step,
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode({ requiresReview: true, reviewTiming: "after" }),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      dryRun: false,
      nodeStates,
      emit,
    });

    expect(res.status).toBe("completed");
    expect(nodeStates["node-1"]).toMatchObject({
      status: "completed",
      summary: "Final output",
    });
    expect(step.run).toHaveBeenCalledWith(
      "restore-after-review-node-1",
      expect.any(Function),
    );
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "workflow-node-complete",
        runId: "run-1",
        nodeId: "node-1",
        state: expect.objectContaining({ status: "completed" }),
      }),
    );
  });

  it("resolves default chat model via resolveDefaultChatProvider without loadWorkflowContext", async () => {
    const mockChat = vi.fn(() => ({ id: "chat-model" }));
    mockResolveDefaultChatProvider.mockResolvedValueOnce({
      sdkProvider: { chat: mockChat },
      modelId: "default-model",
    });
    mockExecuteFilterNode.mockResolvedValueOnce({
      status: "completed",
      activeHandles: ["passed"],
      passed: [{ id: 1 }],
      filteredOutCount: 0,
      summary: "Kept 1",
    });

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-1",
        type: "filter",
        name: "LLM Filter",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "filtered",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          llmPrompt: "Keep valid",
          continueWhenEmpty: true,
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: { ...baseWorkflowRow, modelId: null, reasoningEffort: null },
      initialData: {},
      contextData: { items: [{ id: 1 }] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit,
    });

    expect(outcome.status).toBe("completed");
    expect(mockLoadWorkflowContext).not.toHaveBeenCalled();
    expect(mockResolveDefaultChatProvider).toHaveBeenCalledWith("user-1");
    expect(mockChat).toHaveBeenCalledWith("default-model");
  });

  it("forwards stepIdPrefix in executeNodeWithGates (initial and approval resume) and handles memoized pause replay", async () => {
    const emit = vi.fn().mockResolvedValue(undefined);
    mockSelectFromWhere.mockResolvedValue([{ id: "run-1", status: "running" }]);
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);
    mockExecuteHttpRequestNode
      .mockResolvedValueOnce({ status: 200, statusText: "OK", data: {}, summary: "OK" })
      .mockResolvedValueOnce({ status: 200, statusText: "OK", data: {}, summary: "OK" });

    // 1. Before-review memoized pause replay + stepIdPrefix forwarding on http_request
    const nodeStatesReview: Record<string, any> = {};
    const stepMemoReview = {
      run: vi.fn(async (id: string, fn: () => Promise<unknown>) => {
        if (id === "loop-1-iter-0-pause-before-review-http-1") {
          return "memo-gate-1";
        }
        return fn();
      }),
      waitForEvent: vi.fn().mockResolvedValue({
        data: { runId: "run-1", nodeId: "http-1", gateId: "memo-gate-1", approved: true },
      }),
    } as any;

    const httpNode: WorkflowNode = {
      id: "http-1",
      type: "http_request",
      name: "HTTP",
      position: { x: 0, y: 0 },
      data: {
        kind: "http_request",
        variableName: "httpOut",
        method: "GET",
        url: "https://example.com",
        headers: [],
        requiresReview: true,
      },
    };

    const reviewRes = await executeNodeWithGates({
      step: stepMemoReview,
      runId: "run-1",
      userId: "user-1",
      node: httpNode,
      stepIndex: 0,
      allNodes: [httpNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      dryRun: false,
      nodeStates: nodeStatesReview,
      emit,
      stepIdPrefix: "loop-1-iter-0-",
    });

    expect(reviewRes.status).toBe("completed");
    expect(nodeStatesReview["http-1"]).toMatchObject({ status: "completed" });
    expect(mockExecuteHttpRequestNode).toHaveBeenCalledWith(
      expect.objectContaining({ stepIdPrefix: "loop-1-iter-0-" }),
    );

    // 2. Tool approval resume forwards stepIdPrefix and fails when exceeding max rounds
    const nodeStatesTool: Record<string, any> = {};
    const mockApprovalOutcome = {
      status: "awaiting_tool_approval" as const,
      pendingApprovals: [{ approvalId: "ap-1", toolCallId: "tc-1", toolName: "t", args: {} }],
      approvalMessages: [],
      toolCalls: [],
    };
    mockLoadWorkflowContext.mockResolvedValue({
      resolvedProvider: { sdkProvider: { chat: vi.fn() }, modelId: "m1" },
      allServers: [],
      mcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      kbContext: "",
      availableSkills: [],
      selectedSkills: [],
      linkedSubagents: [],
      mcpCleanup: vi.fn().mockResolvedValue(undefined),
    });
    mockExecuteAiStepNode.mockResolvedValue(mockApprovalOutcome);

    const stepMaxRounds = {
      run: vi.fn(async (id: string, fn: () => Promise<unknown>) => {
        if (id.includes("pause-tool-approval")) {
          return "memo-tool-gate";
        }
        return fn();
      }),
      waitForEvent: vi.fn().mockResolvedValue({
        data: {
          runId: "run-1",
          nodeId: "node-1",
          gateId: "memo-tool-gate",
          approved: true,
          toolDecisions: [{ approvalId: "ap-1", approved: true }],
        },
      }),
    } as any;

    const maxRes = await executeNodeWithGates({
      step: stepMaxRounds,
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [makeAiNode()],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      dryRun: false,
      nodeStates: nodeStatesTool,
      emit,
      stepIdPrefix: "loop-1-iter-1-",
    });

    expect(maxRes).toEqual({ status: "failed" });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        currentNodeId: "node-1",
        errorMessage: "Maximum tool approval rounds exceeded",
        nodeStates: expect.objectContaining({
          "node-1": expect.objectContaining({
            status: "failed",
            errorMessage: "Maximum tool approval rounds exceeded",
          }),
        }),
      }),
    );
  });

  it("returns undefined model when resolveProvider lacks sdkProvider.chat and handles nodeModelId without nodeReasoningEffort", async () => {
    mockSelectFromWhere.mockResolvedValue([{ id: "run-1", status: "running" }]);
    mockResolveProvider.mockResolvedValueOnce({ sdkProvider: {}, modelId: "" });
    mockExecuteFilterNode.mockResolvedValueOnce({
      activeHandles: ["main"],
      items: [],
      excluded: [],
      count: 0,
      totalCount: 0,
      reasoning: "none",
    });

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-2",
        type: "filter",
        name: "Filter",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f2",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          llmPrompt: "Keep",
          continueWhenEmpty: true,
          modelId: "node-model-only",
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { items: [] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(outcome.status).toBe("completed");
    expect(mockExecuteFilterNode).toHaveBeenCalledWith(
      expect.objectContaining({ model: undefined }),
    );

    mockResolveProvider.mockResolvedValueOnce({
      sdkProvider: { chat: vi.fn() },
      modelId: "",
    });
    mockExecuteFilterNode.mockResolvedValueOnce({
      activeHandles: ["main"],
      items: [],
      excluded: [],
      count: 0,
      totalCount: 0,
      reasoning: "none",
    });
    const outcomeNoModelId = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-3",
        type: "filter",
        name: "Filter 3",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f3",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          llmPrompt: "Keep",
          continueWhenEmpty: true,
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { items: [] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(outcomeNoModelId.status).toBe("completed");

    mockResolveProvider.mockResolvedValueOnce({
      sdkProvider: undefined,
      modelId: "m1",
    });
    mockExecuteFilterNode.mockResolvedValueOnce({
      activeHandles: ["main"],
      items: [],
      excluded: [],
      count: 0,
      totalCount: 0,
      reasoning: "none",
    });
    const outcomeNoSdk = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-4",
        type: "filter",
        name: "Filter 4",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f4",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          llmPrompt: "Keep",
          continueWhenEmpty: true,
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { items: [] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(outcomeNoSdk.status).toBe("completed");

    mockResolveDefaultChatProvider.mockRejectedValueOnce(new Error("No default"));
    mockExecuteFilterNode.mockResolvedValueOnce({
      activeHandles: ["main"],
      items: [],
      excluded: [],
      count: 0,
      totalCount: 0,
      reasoning: "none",
    });
    const outcomeDefaultErr = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-5",
        type: "filter",
        name: "Filter 5",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f5",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          llmPrompt: "Keep",
          continueWhenEmpty: true,
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: { ...baseWorkflowRow, modelId: null, reasoningEffort: null },
      initialData: {},
      contextData: { items: [] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(outcomeDefaultErr.status).toBe("completed");

    // resolveNodeChatModel forwards nodeReasoningEffort to resolveDefaultChatProvider when modelId is null
    mockResolveDefaultChatProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
    });
    mockExecuteFilterNode.mockResolvedValueOnce({
      activeHandles: ["main"],
      items: [],
      excluded: [],
      count: 0,
      totalCount: 0,
      reasoning: "none",
    });
    await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "filter-6",
        type: "filter",
        name: "Filter 6",
        position: { x: 0, y: 0 },
        data: {
          kind: "filter",
          variableName: "f6",
          itemsTemplate: "{{items}}",
          evaluationMode: "llm",
          reasoningEffort: "high",
          llmPrompt: "Keep",
          continueWhenEmpty: true,
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: { ...baseWorkflowRow, modelId: null, reasoningEffort: null },
      initialData: {},
      contextData: { items: [] },
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(mockResolveDefaultChatProvider).toHaveBeenCalledWith("user-1", "high");

    // Trigger nodes (manual_trigger & webhook_trigger) and if_condition (llm & deterministic)
    const manualOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "trig-1",
        type: "manual_trigger",
        name: "Manual",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "trigger" },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: { hello: "world" },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(manualOut.status).toBe("completed");

    const webhookOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "trig-2",
        type: "webhook_trigger",
        name: "Webhook",
        position: { x: 0, y: 0 },
        data: { kind: "webhook_trigger", variableName: "missingVar" },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: { webhook: { body: { ok: true } } },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(webhookOut.status).toBe("completed");

    const webhookFallbackOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "trig-3",
        type: "webhook_trigger",
        name: "Webhook 2",
        position: { x: 0, y: 0 },
        data: { kind: "webhook_trigger", variableName: "missingVar" },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: { raw: 1 },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(webhookFallbackOut.status).toBe("completed");

    const ifDetOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "if-det",
        type: "if_condition",
        name: "If Det",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "cond1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      } as WorkflowNode,
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(ifDetOut.status).toBe("completed");

    mockResolveProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
    });
    await expect(
      executeSingleWorkflowNode({
        runId: "run-1",
        userId: "user-1",
        node: {
          id: "if-llm",
          type: "if_condition",
          name: "If LLM",
          position: { x: 0, y: 0 },
          data: {
            kind: "if_condition",
            variableName: "cond2",
            evaluationMode: "llm",
            logic: "and",
            rules: [],
            llmConditionPrompt: "check",
          },
        } as WorkflowNode,
        stepIndex: 0,
        allNodes: [],
        workflowRow: baseWorkflowRow,
        initialData: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        activeWorkbookFilePath: null,
        dryRun: false,
        emit: vi.fn(),
      }),
    ).resolves.toEqual({ status: "failed" });

    // Cancelled run (currentRun missing)
    mockSelectFromWhere.mockResolvedValueOnce([]);
    const cancelledOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(cancelledOut).toEqual({ status: "cancelled" });

    // resolveNodeChatModel catch + outputAttachmentIds + sharedCanvas: false + ai_step failed
    mockResolveProvider.mockRejectedValueOnce(new Error("bad model"));
    await expect(
      executeSingleWorkflowNode({
        runId: "run-1",
        userId: "user-1",
        node: {
          id: "if-err",
          type: "if_condition",
          name: "If Err",
          position: { x: 0, y: 0 },
          data: {
            kind: "if_condition",
            variableName: "condErr",
            evaluationMode: "llm",
            logic: "and",
            rules: [],
            llmConditionPrompt: "check",
          },
        } as WorkflowNode,
        stepIndex: 0,
        allNodes: [],
        workflowRow: baseWorkflowRow,
        initialData: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        activeWorkbookFilePath: null,
        dryRun: false,
        emit: vi.fn(),
      }),
    ).resolves.toEqual({ status: "failed" });

    mockExecuteAiStepNode.mockResolvedValueOnce({ status: "failed" });
    const aiFailOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: ["att-out-1"],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(aiFailOut).toEqual({ status: "failed" });

    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "ok",
      artifact: null,
      currentOutputAttachmentIds: ["att-out-1"],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
    const aiNoSharedCanvas = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: makeAiNode(),
      stepIndex: 0,
      allNodes: [],
      workflowRow: {
        ...baseWorkflowRow,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"], sharedCanvas: false },
      },
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: ["att-out-1"],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(aiNoSharedCanvas.status).toBe("completed");
  });

  it("dispatches render_ui nodes to executeRenderUiNode and threads state/artifact", async () => {
    const uiArtifact = {
      id: "run-1-ui-1",
      type: "ui" as const,
      title: "Metrics",
      content: '{"root":"c","elements":{}}',
    };
    mockExecuteRenderUiNode.mockResolvedValueOnce({
      status: "completed",
      summary: 'Rendered UI template "metrics"',
      artifact: uiArtifact,
      outputAttachmentId: "att-ui-1",
      currentOutputAttachmentIds: ["att-prev", "att-ui-1"],
      state: { total: 42 },
    });

    const out = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "ui-1",
        type: "render_ui",
        name: "Render Metrics",
        position: { x: 0, y: 0 },
        data: {
          kind: "render_ui",
          variableName: "metricsUi",
          templateName: "metrics",
          stateBindings: [{ key: "total", valueTemplate: "{{step1.total}}" }],
        },
      } as WorkflowNode,
      stepIndex: 1,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: { step1: { total: 42 } },
      inputAttachmentIds: [],
      outputAttachmentIds: ["att-prev"],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });

    expect(out.status).toBe("completed");
    if (out.status === "completed") {
      expect(out.activeHandles).toEqual(["main"]);
      expect(out.contextEntry).toEqual({
        artifact: uiArtifact,
        outputAttachmentId: "att-ui-1",
        state: { total: 42 },
      });
      expect(out.outputAttachmentIds).toEqual(["att-prev", "att-ui-1"]);
      expect(out.activeArtifact).toEqual(uiArtifact);
      expect(out.nodeState.artifact).toEqual(uiArtifact);
      expect(out.nodeState.outputAttachmentId).toBe("att-ui-1");
    }

    // sharedCanvas: false clears activeArtifact
    mockExecuteRenderUiNode.mockResolvedValueOnce({
      status: "completed",
      summary: 'Rendered UI template "metrics"',
      artifact: uiArtifact,
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: [],
      state: {},
    });
    const noShared = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "ui-2",
        type: "render_ui",
        name: "Render Metrics",
        position: { x: 0, y: 0 },
        data: {
          kind: "render_ui",
          variableName: "metricsUi2",
          templateName: "metrics",
          stateBindings: [],
        },
      } as WorkflowNode,
      stepIndex: 1,
      allNodes: [],
      workflowRow: {
        ...baseWorkflowRow,
        canvasConfig: {
          enabled: true,
          allowedTypes: ["ui"],
          sharedCanvas: false,
        },
      },
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(noShared.status).toBe("completed");
    if (noShared.status === "completed") {
      expect(noShared.activeArtifact).toBeNull();
    }

    // Failure path fails the workflow run cleanly
    mockExecuteRenderUiNode.mockResolvedValueOnce({
      status: "failed",
      errorMessage: 'UI template "metrics" is missing or disabled.',
    });
    const failedOut = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: {
        id: "ui-3",
        type: "render_ui",
        name: "Render Metrics",
        position: { x: 0, y: 0 },
        data: {
          kind: "render_ui",
          variableName: "metricsUi3",
          templateName: "metrics",
          stateBindings: [],
        },
      } as WorkflowNode,
      stepIndex: 1,
      allNodes: [],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(failedOut).toEqual({ status: "failed" });
  });

  it("pauses render_ui after execution when waitForInput is true and namespaces sanitized userInput", async () => {
    const renderUiGateNode: WorkflowNode = {
      id: "ui-gate",
      type: "render_ui",
      name: "Review Form",
      position: { x: 0, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "reviewForm",
        templateName: "approval-form",
        stateBindings: [],
        waitForInput: true,
      },
    };
    const renderUiNoGateNode: WorkflowNode = {
      ...renderUiGateNode,
      id: "ui-no-gate",
      data: {
        kind: "render_ui",
        variableName: "viewOnly",
        templateName: "approval-form",
        stateBindings: [],
        waitForInput: false,
      },
    };

    expect(
      resolveNodeReviewGate(renderUiGateNode, {
        defaultReviewGate: "none",
        toolApprovalMode: "auto",
        autoApprovedTools: [],
      }),
    ).toBe("after");
    expect(
      resolveNodeReviewGate(renderUiNoGateNode, {
        defaultReviewGate: "after",
        toolApprovalMode: "auto",
        autoApprovedTools: [],
      }),
    ).toBe("none");

    mockExecuteRenderUiNode.mockResolvedValueOnce({
      status: "completed",
      summary: "Rendered approval form",
      artifact: {
        id: "run-1-ui-gate",
        type: "ui",
        title: "Review Form",
        content: '{"root":"x","elements":{"x":{"type":"Text","props":{"content":"hi"}}}}',
      },
      outputAttachmentId: "att-ui-gate",
      currentOutputAttachmentIds: ["att-ui-gate"],
      state: { decisionNote: "draft" },
    });

    const capturedStepIds: string[] = [];
    const pollutedUserInput = JSON.parse(
      '{"decisionNote":"approved-by-human","text":"must-not-shadow-top-level","__proto__":{"bad":true}}',
    );
    const nodeStates: Record<string, any> = {};
    const step = {
      run: vi.fn(async (id: string, fn: () => Promise<unknown>) => {
        capturedStepIds.push(id);
        return fn();
      }),
      waitForEvent: vi.fn(async () => ({
        data: {
          runId: "run-1",
          nodeId: "ui-gate",
          gateId: nodeStates["ui-gate"]?.gateId,
          approved: true,
          userInput: pollutedUserInput,
        },
      })),
    };
    const emit = vi.fn().mockResolvedValue(undefined);
    const contextData: Record<string, unknown> = {};

    const res = await executeNodeWithGates({
      step,
      runId: "run-1",
      userId: "user-1",
      node: renderUiGateNode,
      stepIndex: 0,
      allNodes: [renderUiGateNode],
      workflowRow: {
        ...baseWorkflowRow,
        approvalConfig: {
          defaultReviewGate: "none",
          toolApprovalMode: "auto",
          autoApprovedTools: [],
        },
      },
      initialData: {},
      contextData,
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      nodeStates,
      dryRun: false,
      emit,
      stepIdPrefix: "iter0-",
    });

    expect(res.status).toBe("completed");
    if (res.status === "completed") {
      expect(res.nodeState.userInput).toEqual({
        decisionNote: "approved-by-human",
        text: "must-not-shadow-top-level",
      });
      expect(
        (res.contextEntry as Record<string, unknown>).userInput,
      ).toEqual({
        decisionNote: "approved-by-human",
        text: "must-not-shadow-top-level",
      });
      expect(
        (contextData.reviewForm as Record<string, unknown>).userInput,
      ).toEqual({
        decisionNote: "approved-by-human",
        text: "must-not-shadow-top-level",
      });
    }
    expect(capturedStepIds).toContain("iter0-pause-after-review-ui-gate");
    expect(capturedStepIds).toContain("iter0-restore-after-review-ui-gate");
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "workflow-review-required",
        nodeId: "ui-gate",
        reviewPhase: "after",
        gateId: expect.any(String),
      }),
    );
  });

  it("wraps primitive or array contextEntry safely when attaching userInput", async () => {
    const helpers = await import("@/lib/workflows/workflow-run-helpers");
    const spy = vi
      .spyOn(helpers, "executeSingleWorkflowNode")
      .mockResolvedValueOnce({
        status: "completed",
        activeHandles: ["main"],
        nodeState: { status: "completed", summary: "ok" },
        contextEntry: "scalar-value",
        outputAttachmentIds: [],
        activeWorkbookFilePath: null,
        activeArtifact: null,
      });

    const nodeStates: Record<string, any> = {};
    const contextData: Record<string, unknown> = {};
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);

    const step = {
      run: vi.fn(async (_id: string, fn: () => Promise<unknown>) => fn()),
      waitForEvent: vi.fn(async () => ({
        data: {
          runId: "run-1",
          nodeId: "node-1",
          gateId: nodeStates["node-1"]?.gateId,
          approved: true,
          userInput: { note: "approved" },
        },
      })),
    };

    try {
      const res = await executeNodeWithGates({
        step,
        runId: "run-1",
        userId: "user-1",
        node: makeAiNode({ requiresReview: true, reviewTiming: "after" }),
        stepIndex: 0,
        allNodes: [],
        workflowRow: baseWorkflowRow,
        initialData: {},
        contextData,
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        activeWorkbookFilePath: null,
        activeArtifact: null,
        nodeStates,
        dryRun: false,
        emit: vi.fn().mockResolvedValue(undefined),
      });

      expect(res.status).toBe("completed");
      if (res.status === "completed") {
        expect(res.contextEntry).toEqual({
          value: "scalar-value",
          userInput: { note: "approved" },
        });
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("handles cancelled resume after review approval cleanly", async () => {
    const renderUiGateNode: WorkflowNode = {
      id: "ui-cancel",
      type: "render_ui",
      name: "Cancel Review",
      position: { x: 0, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "cancelForm",
        templateName: "approval-form",
        stateBindings: [],
        waitForInput: true,
      },
    };
    mockExecuteRenderUiNode.mockResolvedValueOnce({
      status: "completed",
      summary: "Rendered",
      artifact: {
        id: "run-1-ui-cancel",
        type: "ui",
        title: "Cancel Review",
        content: '{"root":"x","elements":{"x":{"type":"Text","props":{"content":"hi"}}}}',
      },
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: [],
      state: {},
    });

    const nodeStates: Record<string, any> = {};
    mockUpdateReturning
      .mockResolvedValueOnce([{ id: "run-1" }]) // checkpoint
      .mockResolvedValueOnce([{ id: "run-1" }]) // pause
      .mockResolvedValueOnce([]); // resume returns empty (run cancelled)

    const step = {
      run: vi.fn(async (_id: string, fn: () => Promise<unknown>) => fn()),
      waitForEvent: vi.fn(async () => ({
        data: {
          runId: "run-1",
          nodeId: "ui-cancel",
          gateId: nodeStates["ui-cancel"]?.gateId,
          approved: true,
          userInput: { note: "too late" },
        },
      })),
    };

    const res = await executeNodeWithGates({
      step,
      runId: "run-1",
      userId: "user-1",
      node: renderUiGateNode,
      stepIndex: 0,
      allNodes: [renderUiGateNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      nodeStates,
      dryRun: false,
      emit: vi.fn().mockResolvedValue(undefined),
    });

    expect(res).toEqual({ status: "cancelled" });
  });

  it("seeds schedule_trigger context from variableName, initialData.schedule, or initialData", async () => {
    const scheduleNode: WorkflowNode = {
      id: "sched-1",
      type: "schedule_trigger",
      name: "Daily Schedule",
      position: { x: 0, y: 0 },
      data: {
        kind: "schedule_trigger",
        variableName: "dailySched",
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
      },
    };
    mockSelectFromWhere.mockResolvedValue([{ id: "run-1", status: "running" }]);

    const withSchedule = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: scheduleNode,
      stepIndex: 0,
      allNodes: [scheduleNode],
      workflowRow: baseWorkflowRow,
      initialData: { schedule: { triggeredAt: "2026-06-01T09:00:00Z" } },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn().mockResolvedValue(undefined),
    });
    expect(withSchedule.status).toBe("completed");
    if (withSchedule.status === "completed") {
      expect(withSchedule.contextEntry).toEqual({
        triggeredAt: "2026-06-01T09:00:00Z",
      });
    }

    const withFallback = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: scheduleNode,
      stepIndex: 0,
      allNodes: [scheduleNode],
      workflowRow: baseWorkflowRow,
      initialData: { foo: "bar" },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn().mockResolvedValue(undefined),
    });
    expect(withFallback.status).toBe("completed");
    if (withFallback.status === "completed") {
      expect(withFallback.contextEntry).toEqual({ foo: "bar" });
    }
  });

  it("persists failed node state and actionable message when filter, http_request, or template throws", async () => {
    const { AppException } = await import("@/lib/error/app-exception");
    const { ERROR_CODE } = await import("@/lib/error/error-code");
    const { NonRetriableError } = await import("inngest");
    const { WorkflowGraphError } = await import("@/lib/workflows/dag-planner");

    const filterNode: WorkflowNode = {
      id: "filter-err",
      type: "filter",
      name: "Filter",
      position: { x: 0, y: 0 },
      data: {
        kind: "filter",
        variableName: "filtered",
        itemsTemplate: "{{trigger.items}}",
        evaluationMode: "deterministic",
        logic: "and",
        rules: [],
        continueWhenEmpty: true,
      },
    };
    mockExecuteFilterNode.mockRejectedValueOnce(
      new AppException({
        code: ERROR_CODE.INVALID_INPUT,
        message: 'Filter itemsTemplate "{{trigger.items}}" must resolve to an array',
      }),
    );

    const filterOutcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: filterNode,
      stepIndex: 1,
      allNodes: [filterNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeArtifact: null,
      nodeStates: {
        "trig-1": { status: "completed", summary: "Triggered" },
      },
      dryRun: false,
      emit,
    });
    expect(filterOutcome).toEqual({ status: "failed" });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        currentNodeId: "filter-err",
        errorMessage:
          'Filter itemsTemplate "{{trigger.items}}" must resolve to an array',
        nodeStates: expect.objectContaining({
          "trig-1": { status: "completed", summary: "Triggered" },
          "filter-err": expect.objectContaining({
            status: "failed",
            errorMessage:
              'Filter itemsTemplate "{{trigger.items}}" must resolve to an array',
          }),
        }),
      }),
    );

    const httpNode: WorkflowNode = {
      id: "http-err",
      type: "http_request",
      name: "HTTP",
      position: { x: 0, y: 0 },
      data: {
        kind: "http_request",
        variableName: "http1",
        method: "GET",
        url: "not-a-url",
        headers: [],
      },
    };
    mockExecuteHttpRequestNode.mockReset();
    mockExecuteHttpRequestNode.mockRejectedValueOnce(
      new NonRetriableError("Invalid HTTP request URL: must be a valid http(s) URL"),
    );

    const httpOutcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: httpNode,
      stepIndex: 1,
      allNodes: [httpNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeArtifact: null,
      dryRun: false,
      emit,
    });
    expect(httpOutcome).toEqual({ status: "failed" });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        nodeId: "http-err",
        message: "Invalid HTTP request URL: must be a valid http(s) URL",
        code: ERROR_CODE.INVALID_INPUT,
      }),
    );

    mockExecuteHttpRequestNode.mockRejectedValueOnce(
      new WorkflowGraphError("Workflow contains a cycle"),
    );
    const graphOutcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "user-1",
      node: httpNode,
      stepIndex: 1,
      allNodes: [httpNode],
      workflowRow: baseWorkflowRow,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeArtifact: null,
      dryRun: false,
      emit,
    });
    expect(graphOutcome).toEqual({ status: "failed" });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        nodeId: "http-err",
        message: "Workflow contains a cycle",
        code: ERROR_CODE.INVALID_INPUT,
      }),
    );
  });

  it("falls back to actor default chat model when shared workflow owner modelId fails on if_condition", async () => {
    mockResolveProvider.mockRejectedValueOnce(new Error("Model not found"));
    mockResolveDefaultChatProvider.mockResolvedValueOnce({
      modelId: "actor-default",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
    });

    const outcome = await executeSingleWorkflowNode({
      runId: "run-1",
      userId: "actor-1",
      node: {
        id: "cond-shared",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "c1",
          evaluationMode: "llm",
          logic: "and",
          rules: [],
          modelId: "owner-only-model",
        },
      },
      stepIndex: 0,
      allNodes: [],
      workflowRow: { ...baseWorkflowRow, userId: "owner-1" },
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn().mockResolvedValue(undefined),
    });

    expect(outcome).toEqual({ status: "failed" });
    expect(mockResolveDefaultChatProvider).toHaveBeenCalledWith(
      "actor-1",
      "low",
    );
  });
});
