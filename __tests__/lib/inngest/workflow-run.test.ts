import { NonRetriableError } from "inngest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inngest } from "@/lib/inngest/client";
import { executeWorkflowRun } from "@/lib/inngest/functions/workflow-run";
import { executeNodeWithGates, resolveNodeReviewGate } from "@/lib/workflows/workflow-run-gates";
import {
  executeSingleWorkflowNode,
  failWorkflowRun,
} from "@/lib/workflows/workflow-run-helpers";

vi.mock("@/lib/workflows/workflow-run-gates", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workflows/workflow-run-gates")>();
  return { ...actual, executeNodeWithGates: vi.fn(actual.executeNodeWithGates) };
});

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateReturning = vi.hoisted(() =>
  vi.fn().mockResolvedValue([{ id: "run-1" }]),
);
const mockUpdateWhere = vi.hoisted(() =>
  vi.fn().mockImplementation(() =>
    Object.assign(Promise.resolve([]), { returning: mockUpdateReturning }),
  ),
);
const mockUpdateSet = vi.hoisted(() =>
  vi.fn().mockReturnValue({ where: mockUpdateWhere }),
);
const mockUpdate = vi.hoisted(() =>
  vi.fn().mockReturnValue({ set: mockUpdateSet }),
);

const mockDb = vi.hoisted(() => ({
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: mockSelectWhere,
    })),
  })),
  update: mockUpdate,
}));

vi.mock("@/drizzle/db", () => ({ db: mockDb }));

const mockLoadWorkflowContext = vi.hoisted(() => vi.fn());
const mockExecuteAiStepNode = vi.hoisted(() => vi.fn());
const mockEvaluateIfConditionNode = vi.hoisted(() => vi.fn());
const mockExecuteHttpRequestNode = vi.hoisted(() => vi.fn());
const mockBuildFileContext = vi.hoisted(() => vi.fn());
const mockResolveProvider = vi.hoisted(() => vi.fn());

vi.mock("@/lib/workflows/load-workflow-context", () => ({
  loadWorkflowContext: mockLoadWorkflowContext,
}));
vi.mock("@/lib/workflows/execute-ai-step-node", () => ({
  executeAiStepNode: mockExecuteAiStepNode,
}));
vi.mock("@/lib/workflows/evaluate-if-condition", () => ({
  evaluateIfConditionNode: mockEvaluateIfConditionNode,
}));
vi.mock("@/lib/workflows/execute-http-node", () => ({
  executeHttpRequestNode: mockExecuteHttpRequestNode,
}));
vi.mock("@/lib/workflows/build-file-context", () => ({
  buildFileContext: mockBuildFileContext,
}));
vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: mockResolveProvider,
}));

const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

const baseWorkflow = {
  id: "wf-1",
  userId: "user-1",
  name: "DAG Workflow",
  description: null,
  globalContext: null,
  modelId: null,
  tools: [],
  skillMode: "dynamic" as const,
  skillIds: [],
  knowledgeBaseIds: [],
  subagentIds: [],
  requiresFileUpload: false,
  canvasConfig: {
    enabled: true,
    allowedTypes: ["markdown", "spreadsheet", "html", "mermaid"],
    defaultType: "any",
  },
  approvalConfig: {
    defaultReviewGate: "none" as const,
    toolApprovalMode: "auto" as const,
    autoApprovedTools: [],
  },
};

function createStepMock(waitResults: unknown[] = []) {
  let waitIdx = 0;
  let lastGateId: string | undefined;
  return {
    run: vi.fn(async (name: string, fn: () => unknown) => {
      const result = await fn();
      if (name.startsWith("pause-") && typeof result === "string") {
        lastGateId = result;
      }
      return result;
    }),
    waitForEvent: vi.fn(async () => {
      const next = waitResults[waitIdx++] ?? null;
      if (
        next &&
        typeof next === "object" &&
        "data" in next &&
        next.data &&
        typeof next.data === "object" &&
        !("gateId" in next.data) &&
        lastGateId
      ) {
        return {
          ...next,
          data: { ...(next.data as Record<string, unknown>), gateId: lastGateId },
        };
      }
      return next;
    }),
  };
}

describe("executeWorkflowRun Inngest DAG Function", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);
    mockUpdateWhere.mockImplementation(() =>
      Object.assign(Promise.resolve([]), { returning: mockUpdateReturning }),
    );
    mockBuildFileContext.mockResolvedValue({ attachmentRows: [] });
    mockLoadWorkflowContext.mockResolvedValue({
      allServers: [],
      resolvedProvider: {
        modelId: "gpt-4o",
        sdkProvider: { chat: (id: string) => ({ modelId: id }) },
        modelRow: { capTools: true, capVision: true },
      },
      kbContext: "",
      availableSkills: [],
      selectedSkills: [],
      linkedSubagents: [],
      mcpTools: {},
      toolSourceMap: {},
      mcpCleanup: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("executes full DAG: trigger -> AI step -> If branch (pruning false branch) -> diamond convergence -> HTTP node", async () => {
    const runRow = {
      id: "run-1",
      workflowId: "wf-1",
      userId: "user-1",
      triggerType: "webhook",
      status: "pending",
      dryRun: false,
      initialData: { webhook: { body: { amount: 100 } } },
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      {
        id: "n-trig",
        workflowId: "wf-1",
        type: "webhook_trigger",
        name: "Webhook",
        position: { x: 0, y: 0 },
        data: { kind: "webhook_trigger", variableName: "webhook" },
      },
      {
        id: "n-ai",
        workflowId: "wf-1",
        type: "ai_step",
        name: "Analyze",
        position: { x: 100, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "step1",
          prompt: "Analyze",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
      {
        id: "n-if",
        workflowId: "wf-1",
        type: "if_condition",
        name: "Check",
        position: { x: 200, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "branch1",
          evaluationMode: "deterministic",
          logic: "and",
          rules: [],
        },
      },
      {
        id: "n-true",
        workflowId: "wf-1",
        type: "http_request",
        name: "Notify True",
        position: { x: 300, y: -50 },
        data: {
          kind: "http_request",
          variableName: "httpTrue",
          method: "POST",
          url: "https://example.com/true",
          headers: [],
        },
      },
      {
        id: "n-false",
        workflowId: "wf-1",
        type: "http_request",
        name: "Notify False",
        position: { x: 300, y: 50 },
        data: {
          kind: "http_request",
          variableName: "httpFalse",
          method: "POST",
          url: "https://example.com/false",
          headers: [],
        },
      },
      {
        id: "n-join",
        workflowId: "wf-1",
        type: "http_request",
        name: "Join Final",
        position: { x: 400, y: 0 },
        data: {
          kind: "http_request",
          variableName: "httpJoin",
          method: "GET",
          url: "https://example.com/done",
          headers: [],
        },
      },
    ];
    const edges = [
      { id: "e1", workflowId: "wf-1", sourceNodeId: "n-trig", targetNodeId: "n-ai", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", workflowId: "wf-1", sourceNodeId: "n-ai", targetNodeId: "n-if", sourceHandle: "main", targetHandle: "main" },
      { id: "e3", workflowId: "wf-1", sourceNodeId: "n-if", targetNodeId: "n-true", sourceHandle: "true", targetHandle: "main" },
      { id: "e4", workflowId: "wf-1", sourceNodeId: "n-if", targetNodeId: "n-false", sourceHandle: "false", targetHandle: "main" },
      { id: "e5", workflowId: "wf-1", sourceNodeId: "n-true", targetNodeId: "n-join", sourceHandle: "main", targetHandle: "main" },
      { id: "e6", workflowId: "wf-1", sourceNodeId: "n-false", targetNodeId: "n-join", sourceHandle: "main", targetHandle: "main" },
    ];

    let selectCount = 0;
    mockSelectWhere.mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) return Promise.resolve([runRow]);
      if (selectCount === 2) return Promise.resolve([baseWorkflow]);
      if (selectCount === 3) return Promise.resolve(nodes);
      if (selectCount === 4) return Promise.resolve(edges);
      return Promise.resolve([{ ...runRow, status: "running" }]);
    });

    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "AI summary",
      artifact: null,
      outputAttachmentId: "out-1",
      currentOutputAttachmentIds: ["out-1"],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
    mockEvaluateIfConditionNode.mockResolvedValueOnce({
      branch: "true",
      reasoning: "Matched",
    });
    mockExecuteHttpRequestNode
      .mockResolvedValueOnce({
        status: 200,
        statusText: "OK",
        data: { sent: true },
        summary: "POST true",
      })
      .mockResolvedValueOnce({
        status: 200,
        statusText: "OK",
        data: { joined: true },
        summary: "GET done",
      });

    const fn = (executeWorkflowRun as any).fn;
    const result = await fn({
      event: { data: { runId: "run-1", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock(),
    });

    expect(result).toEqual({ success: true, completed: true });
    // False branch was skipped, so only 2 HTTP nodes executed (n-true and n-join)
    expect(mockExecuteHttpRequestNode).toHaveBeenCalledTimes(2);
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "workflow-node-skipped", nodeId: "n-false" }),
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "workflow-complete",
        runId: "run-1",
        outputAttachmentIds: ["out-1"],
      }),
    );
  });

  it("throws NonRetriableError on cyclic workflow graph", async () => {
    const runRow = {
      id: "run-cyc",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      { id: "a", workflowId: "wf-1", type: "ai_step", name: "A", position: { x: 0, y: 0 }, data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
      { id: "b", workflowId: "wf-1", type: "ai_step", name: "B", position: { x: 100, y: 0 }, data: { kind: "ai_step", variableName: "b", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
    ];
    const edges = [
      { id: "e1", workflowId: "wf-1", sourceNodeId: "a", targetNodeId: "b", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", workflowId: "wf-1", sourceNodeId: "b", targetNodeId: "a", sourceHandle: "main", targetHandle: "main" },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce(edges);

    const fn = (executeWorkflowRun as any).fn;
    await expect(
      fn({
        event: { data: { runId: "run-cyc", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock(),
      }),
    ).rejects.toThrow(NonRetriableError);
  });

  it("handles before/after human review gates and tool approval gates via step.waitForEvent", async () => {
    const runRow = {
      id: "run-gates",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      {
        id: "n-before",
        workflowId: "wf-1",
        type: "ai_step",
        name: "Before Gate",
        position: { x: 0, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "s1",
          prompt: "Run",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: true,
          reviewTiming: "before",
        },
      },
      {
        id: "n-after",
        workflowId: "wf-1",
        type: "ai_step",
        name: "After + Tool Gate",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "s2",
          prompt: "Run 2",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: true,
          reviewTiming: "after",
        },
      },
    ];

    let selectCount = 0;
    mockSelectWhere.mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) return Promise.resolve([runRow]);
      if (selectCount === 2) return Promise.resolve([baseWorkflow]);
      if (selectCount === 3) return Promise.resolve(nodes);
      if (selectCount === 4) return Promise.resolve([]);
      return Promise.resolve([{ ...runRow, status: "running" }]);
    });

    mockExecuteAiStepNode
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Step 1 done",
        artifact: null,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      })
      .mockResolvedValueOnce({
        status: "awaiting_tool_approval",
        pendingApprovals: [
          {
            approvalId: "app-1",
            toolCallId: "tc-1",
            toolName: "delete_item",
            args: {},
            signature: "sig-1",
          },
        ],
        toolCalls: [],
      })
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Step 2 done",
        artifact: null,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      });

    const stepMock = createStepMock([
      { data: { runId: "run-gates", nodeId: "n-before", approved: true } },
      {
        data: {
          runId: "run-gates",
          nodeId: "n-after",
          approved: true,
          toolDecisions: [{ approvalId: "app-1", approved: true }],
        },
      },
      { data: { runId: "run-gates", nodeId: "n-after", approved: true } },
    ]);

    const fn = (executeWorkflowRun as any).fn;
    const result = await fn({
      event: { data: { runId: "run-gates", workflowId: "wf-1", userId: "user-1" } },
      step: stepMock,
    });

    expect(result).toEqual({ success: true, completed: true });
    expect(stepMock.waitForEvent).toHaveBeenCalledTimes(3);
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "workflow-tool-approval-required",
        nodeId: "n-after",
      }),
    );
  });

  it("fails run when review gate rejects or times out", async () => {
    const runRow = {
      id: "run-rej",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      {
        id: "n-1",
        workflowId: "wf-1",
        type: "http_request",
        name: "HTTP",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request",
          variableName: "h1",
          method: "POST",
          url: "https://example.com",
          headers: [],
          requiresReview: true,
        },
      },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce([]);

    const fn = (executeWorkflowRun as any).fn;
    const rejected = await fn({
      event: { data: { runId: "run-rej", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([
        { data: { runId: "run-rej", nodeId: "n-1", approved: false } },
      ]),
    });
    expect(rejected).toEqual({ success: false, rejected: true });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Rejected by reviewer",
      }),
    );

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce([]);

    await expect(fn({
      event: { data: { runId: "run-rej", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([]),
    })).rejects.toThrow(NonRetriableError);

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Approval timed out",
      }),
    );
  });

  it("handles missing run, missing workflow, cancelled run, and onFailure callback", async () => {
    const fn = (executeWorkflowRun as any).fn;

    mockSelectWhere.mockResolvedValueOnce([]);
    await expect(
      fn({
        event: { data: { runId: "missing", workflowId: "wf-1", userId: "u1" } },
        step: createStepMock(),
      }),
    ).rejects.toThrow("Workflow run missing not found");

    mockSelectWhere
      .mockResolvedValueOnce([{ id: "run-1", workflowId: "wf-missing" }])
      .mockResolvedValueOnce([]);
    await expect(
      fn({
        event: { data: { runId: "run-1", workflowId: "wf-missing", userId: "u1" } },
        step: createStepMock(),
      }),
    ).rejects.toThrow(NonRetriableError);

    const onFailure = (executeWorkflowRun as any).opts?.onFailure;
    expect(typeof onFailure).toBe("function");
    await onFailure({
      event: { data: { event: { data: {} } } },
      error: new Error("Ignored"),
    });
    vi.spyOn(inngest.realtime, "publish").mockRejectedValueOnce(new Error("rt-err"));
    await onFailure({
      event: { data: { event: { data: { runId: "run-err" } } } },
      error: new Error("Boom"),
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: expect.stringContaining("Something went wrong"),
      }),
    );

    // Already-failed runs are not overwritten by onFailure
    mockUpdateReturning.mockResolvedValueOnce([]);
    const publishBefore = vi.mocked(inngest.realtime.publish).mock.calls.length;
    await onFailure({
      event: { data: { event: { data: { runId: "run-already-failed" } } } },
      error: new Error("Boom again"),
    });
    expect(vi.mocked(inngest.realtime.publish).mock.calls.length).toBe(publishBefore);

    // WorkflowGraphError and NonRetriableError preserve actionable messages in onFailure
    const { WorkflowGraphError } = await import("@/lib/workflows/dag-planner");
    mockUpdateReturning.mockResolvedValueOnce([{ id: "run-graph-err" }]);
    await onFailure({
      event: { data: { event: { data: { runId: "run-graph-err" } } } },
      error: new WorkflowGraphError("Workflow contains a cycle"),
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Workflow contains a cycle",
      }),
    );

    mockUpdateReturning.mockResolvedValueOnce([{ id: "run-nonret" }]);
    await onFailure({
      event: { data: { event: { data: { runId: "run-nonret" } } } },
      error: new NonRetriableError("Nested loops are not supported"),
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Nested loops are not supported",
      }),
    );
  });

  it("covers null runRow arrays, after-review rejection, tool resume without toolDecisions, webhook seed fallback, and llm resolveProvider failure", async () => {
    // 1. resolveNodeReviewGate with requiresReview: true and defaultReviewGate: "none"
    expect(
      resolveNodeReviewGate(
        {
          id: "n-rev",
          type: "ai_step",
          name: "Step",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", variableName: "s", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: true },
        },
        { defaultReviewGate: "none", toolApprovalMode: "auto", autoApprovedTools: [] },
      ),
    ).toBe("after");

    // 2. failWorkflowRun with undefined nodeId
    await failWorkflowRun("r-1", undefined, "Direct fail", vi.fn());
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ currentNodeId: null, errorMessage: "Direct fail" }),
    );

    // 3. webhook_trigger without webhook/var key + if_condition with resolveProvider failure
    mockSelectWhere.mockResolvedValue([{ id: "r-1", status: "running" }]);
    mockResolveProvider.mockRejectedValueOnce(new Error("Provider missing"));
    mockEvaluateIfConditionNode.mockResolvedValueOnce({ branch: "false", reasoning: "nope" });

    const hookOut = await executeSingleWorkflowNode({
      runId: "r-1",
      userId: "u-1",
      node: {
        id: "n-hook",
        type: "webhook_trigger",
        name: "Hook",
        position: { x: 0, y: 0 },
        data: { kind: "webhook_trigger", variableName: "customHook" },
      },
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflow as any,
      initialData: { payload: 123 },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(hookOut.status).toBe("completed");
    if (hookOut.status === "completed") {
      expect(hookOut.contextEntry).toEqual({ payload: 123 });
    }

    const manualFallbackOut = await executeSingleWorkflowNode({
      runId: "r-1",
      userId: "u-1",
      node: {
        id: "n-man",
        type: "manual_trigger",
        name: "Manual",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "manualVar" },
      },
      stepIndex: 0,
      allNodes: [],
      workflowRow: baseWorkflow as any,
      initialData: { custom: 42 },
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(manualFallbackOut.status).toBe("completed");
    if (manualFallbackOut.status === "completed") {
      expect(manualFallbackOut.contextEntry).toEqual({ custom: 42 });
    }

    const ifOut = await executeSingleWorkflowNode({
      runId: "r-1",
      userId: "u-1",
      node: {
        id: "n-if-fail",
        type: "if_condition",
        name: "If",
        position: { x: 0, y: 0 },
        data: { kind: "if_condition", variableName: "c", evaluationMode: "llm", logic: "and", rules: [], modelId: "missing" },
      },
      stepIndex: 1,
      allNodes: [],
      workflowRow: baseWorkflow as any,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(ifOut.status).toBe("completed");

    // 4. executeWorkflowRun with null runRow fields, tool approval event without data, and after-review rejection
    const nullRunRow = {
      id: "run-null",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: null,
      nodeStates: null,
      contextData: null,
      inputAttachmentIds: null,
      outputAttachmentIds: null,
    };
    const afterRejectNodes = [
      {
        id: "n-ai-after",
        workflowId: "wf-1",
        type: "ai_step",
        name: "AfterReject",
        position: { x: 0, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "s1",
          prompt: "Go",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: true,
          reviewTiming: "after",
        },
      },
    ];
    let selIdx = 0;
    mockSelectWhere.mockImplementation(() => {
      selIdx++;
      if (selIdx === 1) return Promise.resolve([nullRunRow]);
      if (selIdx === 2) return Promise.resolve([baseWorkflow]);
      if (selIdx === 3) return Promise.resolve(afterRejectNodes);
      if (selIdx === 4) return Promise.resolve([]);
      return Promise.resolve([{ ...nullRunRow, status: "running" }]);
    });
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-x", toolCallId: "t-x", toolName: "t", args: {}, signature: "s" },
      ],
      toolCalls: [],
    });

    const fn = (executeWorkflowRun as any).fn;
    // 4a. Malformed tool approval event (missing decisions / data undefined) fails closed
    await expect(fn({
      event: { data: { runId: "run-null", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([{ data: undefined }]),
    })).rejects.toThrow(NonRetriableError);

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Invalid tool approval event",
      }),
    );

    // 4b. After tool approval, after-review rejection stops the workflow
    selIdx = 0;
    mockSelectWhere.mockImplementation(() => {
      selIdx++;
      if (selIdx === 1) return Promise.resolve([nullRunRow]);
      if (selIdx === 2) return Promise.resolve([baseWorkflow]);
      if (selIdx === 3) return Promise.resolve(afterRejectNodes);
      if (selIdx === 4) return Promise.resolve([]);
      return Promise.resolve([{ ...nullRunRow, status: "running" }]);
    });
    mockExecuteAiStepNode
      .mockResolvedValueOnce({
        status: "awaiting_tool_approval",
        pendingApprovals: [
          { approvalId: "a-x", toolCallId: "t-x", toolName: "t", args: {}, signature: "s" },
        ],
        toolCalls: [],
      })
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Done",
        artifact: null,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      });
    const afterRej = await fn({
      event: { data: { runId: "run-null", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([
        {
          data: {
            runId: "run-null",
            nodeId: "n-ai-after",
            approved: true,
            toolDecisions: [{ approvalId: "a-x", approved: true }],
          },
        },
        { data: { runId: "run-null", nodeId: "n-ai-after", approved: false } },
      ]),
    });
    expect(afterRej).toEqual({ success: false, rejected: true });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Rejected by reviewer",
      }),
    );
  });

  it("handles tool approval timeout, cancelled mid-run, failed AI step, hybrid If model lookup, file upload attachments, and realtime publish error", async () => {
    const publishSpy = vi.spyOn(inngest.realtime, "publish");
    publishSpy.mockRejectedValueOnce(new Error("Realtime offline")).mockRejectedValueOnce("raw");

    const runRow = {
      id: "run-edge",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: { trig: { ok: true } },
      nodeStates: null,
      contextData: null,
      inputAttachmentIds: ["att-in-1"],
      outputAttachmentIds: ["att-out-1"],
    };
    const nodes = [
      {
        id: "n-trig",
        workflowId: "wf-1",
        type: "manual_trigger",
        name: "Trig",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "trig" },
      },
      {
        id: "n-if",
        workflowId: "wf-1",
        type: "if_condition",
        name: "HybridIf",
        position: { x: 100, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "cond",
          evaluationMode: "hybrid",
          logic: "and",
          rules: [],
          modelId: "gpt-4o",
        },
      },
      {
        id: "n-if-fallback",
        workflowId: "wf-1",
        type: "if_condition",
        name: "HybridIfFallback",
        position: { x: 150, y: 0 },
        data: {
          kind: "if_condition",
          variableName: "cond2",
          evaluationMode: "llm",
          logic: "and",
          rules: [],
        },
      },
      {
        id: "n-ai",
        workflowId: "wf-1",
        type: "ai_step",
        name: "AskTool",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "s1",
          prompt: "Run",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: true,
        },
      },
    ];
    const edges = [
      { id: "e1", workflowId: "wf-1", sourceNodeId: "n-trig", targetNodeId: "n-if", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", workflowId: "wf-1", sourceNodeId: "n-if", targetNodeId: "n-if-fallback", sourceHandle: "true", targetHandle: "main" },
      { id: "e3", workflowId: "wf-1", sourceNodeId: "n-if-fallback", targetNodeId: "n-ai", sourceHandle: "true", targetHandle: "main" },
    ];
    const wfBefore = {
      ...baseWorkflow,
      requiresFileUpload: true,
      approvalConfig: {
        defaultReviewGate: "before" as const,
        toolApprovalMode: "auto" as const,
        autoApprovedTools: [],
      },
    };

    mockResolveProvider.mockResolvedValueOnce({
      modelId: "gpt-4o",
      sdkProvider: { chat: (id: string) => ({ modelId: id }) },
    });
    mockEvaluateIfConditionNode.mockResolvedValue({ branch: "true", reasoning: "ok" });
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        {
          approvalId: "ap-to",
          toolCallId: "tc-to",
          toolName: "delete_all",
          args: {},
          signature: "sig",
        },
      ],
      toolCalls: [],
    });

    let selCount = 0;
    mockSelectWhere.mockImplementation(() => {
      selCount++;
      if (selCount === 1) return Promise.resolve([runRow]);
      if (selCount === 2) return Promise.resolve([wfBefore]);
      if (selCount === 3) return Promise.resolve(nodes);
      if (selCount === 4) return Promise.resolve(edges);
      return Promise.resolve([{ ...runRow, status: "running" }]);
    });

    const fn = (executeWorkflowRun as any).fn;
    // Approve before review, then timeout on tool approval waitForEvent
    await expect(fn({
      event: { data: { runId: "run-edge", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([
        { data: { runId: "run-edge", nodeId: "n-ai", approved: true } },
        null,
      ]),
    })).rejects.toThrow(NonRetriableError);


    // Cancelled mid-run when workflowRun status is already failed
    selCount = 0;
    mockSelectWhere.mockImplementation(() => {
      selCount++;
      if (selCount === 1) return Promise.resolve([runRow]);
      if (selCount === 2) return Promise.resolve([wfBefore]);
      if (selCount === 3) return Promise.resolve([nodes[0]]);
      if (selCount === 4) return Promise.resolve([]);
      return Promise.resolve([{ ...runRow, status: "failed" }]);
    });
    const cancelledRes = await fn({
      event: { data: { runId: "run-edge", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([]),
    });
    expect(cancelledRes).toEqual({ success: false, cancelled: true });

    for (const { status, error } of [
      { status: "failed", error: NonRetriableError },
      { status: "unknown", error: "Unhandled workflow node outcome" },
    ]) {
      selCount = 0;
      mockSelectWhere.mockImplementation(() => {
        selCount++;
        if (selCount === 1) return Promise.resolve([{ ...runRow, inputAttachmentIds: [], outputAttachmentIds: [] }]);
        if (selCount === 2) return Promise.resolve([baseWorkflow]);
        if (selCount === 3) return Promise.resolve([{ ...nodes[3], data: { ...nodes[3].data, requiresReview: false } }]);
        if (selCount === 4) return Promise.resolve([]);
        return Promise.resolve([{ ...runRow, status: "running" }]);
      });
      if (status === "failed") {
        mockExecuteAiStepNode.mockResolvedValueOnce({ status, errorMessage: "AI failed" });
      } else {
        vi.mocked(executeNodeWithGates).mockResolvedValueOnce(
          { status } as unknown as Awaited<ReturnType<typeof executeNodeWithGates>>,
        );
      }
      await expect(fn({
        event: { data: { runId: "run-edge", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([]),
      })).rejects.toThrow(error);
    }

  });

  it("passes activeArtifact from step 1 to step 2 when sharedCanvas is enabled", async () => {
    const runRow = {
      id: "run-shared",
      workflowId: "wf-1",
      userId: "user-1",
      triggerType: "manual",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      {
        id: "n1",
        workflowId: "wf-1",
        type: "ai_step",
        name: "Lexus",
        position: { x: 0, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "step1",
          prompt: "Add Lexus",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
      {
        id: "n2",
        workflowId: "wf-1",
        type: "ai_step",
        name: "BMW",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "step2",
          prompt: "Add BMW",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
    ];
    const edges = [
      {
        id: "e1",
        workflowId: "wf-1",
        sourceNodeId: "n1",
        targetNodeId: "n2",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ];

    let selCount = 0;
    mockSelectWhere.mockImplementation(() => {
      selCount++;
      if (selCount === 1) return Promise.resolve([runRow]);
      if (selCount === 2) return Promise.resolve([{ ...baseWorkflow, canvasConfig: { ...baseWorkflow.canvasConfig, sharedCanvas: true } }]);
      if (selCount === 3) return Promise.resolve(nodes);
      if (selCount === 4) return Promise.resolve(edges);
      return Promise.resolve([{ ...runRow, status: "running" }]);
    });

    const step1Art = {
      id: "art-1",
      type: "spreadsheet" as const,
      title: "Specs",
      content: '{"sheets":[{"name":"Sheet1","data":[["Lexus"]]}]}',
    };
    const step2Art = {
      id: "art-1",
      type: "spreadsheet" as const,
      title: "Specs",
      content: '{"sheets":[{"name":"Sheet1","data":[["Lexus"],["BMW"]]}]}',
    };

    mockExecuteAiStepNode
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Added Lexus",
        artifact: step1Art,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      })
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Added BMW",
        artifact: step2Art,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      });

    const fn = (executeWorkflowRun as any).fn;
    const res = await fn({
      event: { data: { runId: "run-shared", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock([]),
    });

    expect(res).toEqual({ success: true, completed: true });
    expect(mockExecuteAiStepNode).toHaveBeenCalledTimes(2);
    expect(mockExecuteAiStepNode.mock.calls[0][0].activeArtifact).toBeNull();
    expect(mockExecuteAiStepNode.mock.calls[1][0].activeArtifact).toEqual(step1Art);
  });

  it("handles cancellation guards in init, finalize, review/tool gates, invalid review event, bulk tool rejection, and sharedCanvas false", async () => {
    const fn = (executeWorkflowRun as any).fn;
    const baseRun = {
      id: "run-guard",
      workflowId: "wf-1",
      userId: "user-1",
      triggerType: "manual",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const reviewNode = {
      id: "n-rev",
      workflowId: "wf-1",
      type: "ai_step" as const,
      name: "RevStep",
      position: { x: 0, y: 0 },
      data: {
        kind: "ai_step" as const,
        variableName: "s1",
        prompt: "Go",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: true,
        reviewTiming: "before" as const,
      },
    };

    const seedSelect = (nodes: unknown[]) => {
      let idx = 0;
      mockSelectWhere.mockImplementation(() => {
        idx++;
        if (idx === 1) return Promise.resolve([baseRun]);
        if (idx === 2) return Promise.resolve([baseWorkflow]);
        if (idx === 3) return Promise.resolve(nodes);
        if (idx === 4) return Promise.resolve([]);
        return Promise.resolve([{ ...baseRun, status: "running" }]);
      });
    };

    // 1. init cancelled before run starts
    seedSelect([reviewNode]);
    mockUpdateReturning.mockResolvedValueOnce([]);
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([]),
      }),
    ).resolves.toEqual({ success: false, cancelled: true });

    // 2. finalize cancelled right before completion
    seedSelect([{ ...reviewNode, data: { ...reviewNode.data, requiresReview: false } }]);
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "OK",
      artifact: null,
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
    mockUpdateReturning
      .mockResolvedValueOnce([{ id: "run-guard" }]) // init
      .mockResolvedValueOnce([{ id: "run-guard" }]) // checkpoint
      .mockResolvedValueOnce([]); // finalize
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([]),
      }),
    ).resolves.toEqual({ success: false, cancelled: true });

    // 3. awaitHumanReviewGate pause fails (already failed/cancelled)
    seedSelect([reviewNode]);
    mockUpdateReturning
      .mockResolvedValueOnce([{ id: "run-guard" }]) // init
      .mockResolvedValueOnce([]); // pause review
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([]),
      }),
    ).resolves.toEqual({ success: false, cancelled: true });

    // 4. awaitHumanReviewGate receives malformed non-boolean approved
    seedSelect([reviewNode]);
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([
          { data: { runId: "run-guard", nodeId: "n-rev", approved: "invalid" } },
        ]),
      }),
    ).rejects.toThrow(NonRetriableError);

    // 5. resolvePendingToolApprovalLoop: pause fails -> cancelled
    const toolNode = {
      ...reviewNode,
      data: { ...reviewNode.data, requiresReview: false },
    };
    seedSelect([toolNode]);
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-1", toolCallId: "t-1", toolName: "rm", args: {}, signature: "sig" },
      ],
      toolCalls: [],
    });
    mockUpdateReturning
      .mockResolvedValueOnce([{ id: "run-guard" }]) // init
      .mockResolvedValueOnce([]); // pause tool approval
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([]),
      }),
    ).resolves.toEqual({ success: false, cancelled: true });

    // 6. resolvePendingToolApprovalLoop: approved: true with undefined toolDecisions -> fails closed
    seedSelect([toolNode]);
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-1", toolCallId: "t-1", toolName: "rm", args: {}, signature: "sig" },
      ],
      toolCalls: [],
    });
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([
          { data: { runId: "run-guard", nodeId: "n-rev", approved: true } },
        ]),
      }),
    ).rejects.toThrow(NonRetriableError);

    // 7. resolvePendingToolApprovalLoop: unflagged bulk reject (approved: false) maps decisions & completes (Jobs Deny compatibility)
    seedSelect([toolNode]);
    mockExecuteAiStepNode
      .mockResolvedValueOnce({
        status: "awaiting_tool_approval",
        pendingApprovals: [
          { approvalId: "a-1", toolCallId: "t-1", toolName: "rm", args: {}, signature: "sig" },
        ],
        toolCalls: [],
      })
      .mockResolvedValueOnce({
        status: "completed",
        summary: "Declined tool safely",
        artifact: null,
        currentOutputAttachmentIds: [],
        currentAttachmentRows: [],
        activeWorkbookFilePath: null,
        toolCalls: [],
      });
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([
          { data: { runId: "run-guard", nodeId: "n-rev", approved: false } },
        ]),
      }),
    ).resolves.toEqual({ success: true, completed: true });

    // 7b. resolvePendingToolApprovalLoop: explicit stopRun: true + approved: false terminates without resuming
    const downstreamNode = {
      id: "n-down",
      type: "ai_step" as const,
      name: "Downstream",
      position: { x: 200, y: 0 },
      data: {
        kind: "ai_step" as const,
        variableName: "down",
        prompt: "downstream",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
      },
    };
    const downstreamEdge = {
      id: "e-rev-down",
      sourceNodeId: "n-rev",
      targetNodeId: "n-down",
      sourceHandle: "main",
      targetHandle: "main",
    };
    seedSelect([toolNode, downstreamNode], [downstreamEdge]);
    mockExecuteAiStepNode.mockClear();
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-stop", toolCallId: "t-stop", toolName: "rm", args: {}, signature: "sig" },
      ],
      toolCalls: [],
    });
    const stopStep = createStepMock([
      {
        data: {
          runId: "run-guard",
          nodeId: "n-rev",
          approved: false,
          stopRun: true,
        },
      },
    ]);
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: stopStep,
      }),
    ).resolves.toEqual({ success: false, rejected: true });
    expect(mockExecuteAiStepNode).toHaveBeenCalledTimes(1);
    expect(stopStep.run).not.toHaveBeenCalledWith(
      expect.stringContaining("resume-node-"),
      expect.any(Function),
    );
    expect(stopStep.run).not.toHaveBeenCalledWith(
      expect.stringContaining("checkpoint-node-"),
      expect.any(Function),
    );
    expect(stopStep.run).not.toHaveBeenCalledWith(
      "finalize-workflow-run",
      expect.any(Function),
    );

    // 7c. resolvePendingToolApprovalLoop: contradictory stopRun: true + approved: true fails closed
    seedSelect([toolNode]);
    mockExecuteAiStepNode.mockClear();
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-bad", toolCallId: "t-bad", toolName: "rm", args: {}, signature: "sig" },
      ],
      toolCalls: [],
    });
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([
          {
            data: {
              runId: "run-guard",
              nodeId: "n-rev",
              approved: true,
              stopRun: true,
            },
          },
        ]),
      }),
    ).rejects.toThrow(NonRetriableError);
    expect(mockExecuteAiStepNode).toHaveBeenCalledTimes(1);

    // 8. resolvePendingToolApprovalLoop: resume DB guard returns [] -> cancelled
    seedSelect([toolNode]);
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "awaiting_tool_approval",
      pendingApprovals: [
        { approvalId: "a-1", toolCallId: "t-1", toolName: "rm", args: {}, signature: "sig" },
      ],
      toolCalls: [],
    });
    mockUpdateReturning
      .mockResolvedValueOnce([{ id: "run-guard" }]) // init
      .mockResolvedValueOnce([{ id: "run-guard" }]) // pause
      .mockResolvedValueOnce([]); // resume guard
    await expect(
      fn({
        event: { data: { runId: "run-guard", workflowId: "wf-1", userId: "user-1" } },
        step: createStepMock([
          {
            data: {
              runId: "run-guard",
              nodeId: "n-rev",
              approved: true,
              toolDecisions: [{ approvalId: "a-1", approved: true }],
            },
          },
        ]),
      }),
    ).resolves.toEqual({ success: false, cancelled: true });

    // 9. failWorkflowRun does not emit when update returning is empty, and executeSingleWorkflowNode sharedCanvas=false returns null activeArtifact
    const emitSpy = vi.fn();
    mockUpdateReturning.mockResolvedValueOnce([]);
    await failWorkflowRun("r-already-failed", "n1", "Ignored emit", emitSpy);
    expect(emitSpy).not.toHaveBeenCalled();

    mockSelectWhere.mockResolvedValue([{ id: "r-sc", status: "running" }]);
    mockExecuteAiStepNode.mockResolvedValueOnce({
      status: "completed",
      summary: "Done",
      artifact: { id: "a1", type: "markdown", title: "Doc", content: "# Hi" },
      currentOutputAttachmentIds: [],
      currentAttachmentRows: [],
      activeWorkbookFilePath: null,
      toolCalls: [],
    });
    const noSharedOut = await executeSingleWorkflowNode({
      runId: "r-sc",
      userId: "user-1",
      node: toolNode,
      stepIndex: 0,
      allNodes: [toolNode],
      workflowRow: {
        ...baseWorkflow,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"], defaultType: "any", sharedCanvas: false },
      } as any,
      initialData: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      activeWorkbookFilePath: null,
      activeArtifact: null,
      dryRun: false,
      emit: vi.fn(),
    });
    expect(noSharedOut.status).toBe("completed");
    if (noSharedOut.status === "completed") {
      expect(noSharedOut.activeArtifact).toBeNull();
    }
  });

  it("skips inactive trigger branches on dual-trigger workflows (webhook run skips manual_trigger)", async () => {
    const runRow = {
      id: "run-dual",
      workflowId: "wf-dual",
      userId: "user-1",
      triggerType: "webhook" as const,
      status: "pending" as const,
      dryRun: false,
      initialData: { webhook: { body: { hello: "world" } } },
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    const nodes = [
      {
        id: "t-manual",
        type: "manual_trigger",
        name: "Manual",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "manual" },
      },
      {
        id: "n-manual",
        type: "http_request",
        name: "Manual HTTP",
        position: { x: 100, y: 0 },
        data: {
          kind: "http_request",
          variableName: "manualHttp",
          method: "GET",
          url: "https://example.com/manual",
          headers: [],
        },
      },
      {
        id: "t-webhook",
        type: "webhook_trigger",
        name: "Webhook",
        position: { x: 0, y: 100 },
        data: { kind: "webhook_trigger", variableName: "webhook" },
      },
      {
        id: "n-webhook",
        type: "http_request",
        name: "Webhook HTTP",
        position: { x: 100, y: 100 },
        data: {
          kind: "http_request",
          variableName: "webhookHttp",
          method: "GET",
          url: "https://example.com/webhook",
          headers: [],
        },
      },
    ];
    const edges = [
      { id: "e1", sourceNodeId: "t-manual", targetNodeId: "n-manual", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", sourceNodeId: "t-webhook", targetNodeId: "n-webhook", sourceHandle: "main", targetHandle: "main" },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce(edges)
      .mockResolvedValue([{ id: "run-dual", status: "running" }]);

    mockExecuteHttpRequestNode.mockResolvedValueOnce({
      status: 200,
      statusText: "OK",
      data: { ok: true },
      summary: "OK",
    });

    const fn = (executeWorkflowRun as any).fn;
    const res = await fn({
      event: { data: { runId: "run-dual", workflowId: "wf-dual", userId: "user-1" } },
      step: createStepMock(),
    });

    expect(res).toEqual({ success: true, completed: true });
    expect(mockExecuteHttpRequestNode).toHaveBeenCalledTimes(1);
    expect(mockExecuteHttpRequestNode).toHaveBeenCalledWith(
      expect.objectContaining({ nodeId: "n-webhook" }),
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "workflow-node-skipped",
        nodeId: "t-manual",
      }),
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "workflow-node-skipped",
        nodeId: "n-manual",
      }),
    );
  });

  it("wraps WorkflowGraphError as NonRetriableError and rethrows unexpected errors during init", async () => {
    const runRow = {
      id: "run-cycle",
      workflowId: "wf-cycle",
      userId: "user-1",
      triggerType: "manual",
      status: "pending",
      currentNodeId: null,
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      errorMessage: null,
    };
    const nodes = [
      { id: "n1", workflowId: "wf-cycle", type: "ai_step", name: "A", position: { x: 0, y: 0 }, data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
      { id: "n2", workflowId: "wf-cycle", type: "ai_step", name: "B", position: { x: 100, y: 0 }, data: { kind: "ai_step", variableName: "b", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
    ];
    const edges = [
      { id: "e1", workflowId: "wf-cycle", sourceNodeId: "n1", targetNodeId: "n2", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", workflowId: "wf-cycle", sourceNodeId: "n2", targetNodeId: "n1", sourceHandle: "main", targetHandle: "main" },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce(edges);

    const fn = (executeWorkflowRun as any).fn;
    await expect(
      fn({
        event: { data: { runId: "run-cycle", workflowId: "wf-cycle", userId: "user-1" } },
        step: createStepMock(),
      }),
    ).rejects.toThrow(NonRetriableError);

    // Non-WorkflowGraphError thrown inside validateAndSortWorkflowGraph rethrows as-is (line 143)
    const dagPlanner = await import("@/lib/workflows/dag-planner");
    const sortSpy = vi
      .spyOn(dagPlanner, "validateAndSortWorkflowGraph")
      .mockImplementationOnce(() => {
        throw new RangeError("unexpected graph error");
      });

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    try {
      await expect(
        fn({
          event: { data: { runId: "run-cycle", workflowId: "wf-cycle", userId: "user-1" } },
          step: createStepMock(),
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      sortSpy.mockRestore();
    }
  });

  it("emits workflow-node-skipped for loop body nodes when the loop itself is skipped", async () => {
    const runRow = {
      id: "run-skip-loop",
      workflowId: "wf-skip-loop",
      userId: "user-1",
      triggerType: "manual",
      status: "pending",
      currentNodeId: null,
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      errorMessage: null,
    };
    const nodes = [
      { id: "t-webhook", workflowId: "wf-skip-loop", type: "webhook_trigger", name: "Webhook", position: { x: 0, y: 0 }, data: { kind: "webhook_trigger", variableName: "webhook" } },
      { id: "loop-1", workflowId: "wf-skip-loop", type: "loop", name: "Loop", position: { x: 200, y: 0 }, data: { kind: "loop", variableName: "loop1", mode: "count", count: 2, maxIterations: 10 } },
      { id: "body-1", workflowId: "wf-skip-loop", type: "http_request", name: "Body", position: { x: 400, y: 0 }, data: { kind: "http_request", variableName: "body1", method: "GET", url: "https://example.com", headers: [] } },
    ];
    const edges = [
      { id: "e1", workflowId: "wf-skip-loop", sourceNodeId: "t-webhook", targetNodeId: "loop-1", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", workflowId: "wf-skip-loop", sourceNodeId: "loop-1", targetNodeId: "body-1", sourceHandle: "body", targetHandle: "main" },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce(edges)
      .mockResolvedValue([{ id: "run-skip-loop", status: "running" }]);

    const fn = (executeWorkflowRun as any).fn;
    const res = await fn({
      event: { data: { runId: "run-skip-loop", workflowId: "wf-skip-loop", userId: "user-1" } },
      step: createStepMock(),
    });

    expect(res).toEqual({ success: true, completed: true });
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "workflow-node-skipped", nodeId: "loop-1" }),
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "workflow-node-skipped", nodeId: "body-1" }),
    );
  });

  it("extracts activeScheduleNodeId from initialData.schedule.nodeId for schedule runs", async () => {
    const runRow = {
      id: "run-sched-1",
      workflowId: "wf-sched-1",
      userId: "user-1",
      triggerType: "schedule",
      status: "pending",
      currentNodeId: null,
      dryRun: false,
      initialData: { schedule: { nodeId: "t-sched-active" } },
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      errorMessage: null,
    };
    const nodes = [
      { id: "t-sched-active", workflowId: "wf-sched-1", type: "schedule_trigger", name: "Active Schedule", position: { x: 0, y: 0 }, data: { kind: "schedule_trigger", variableName: "schedA", cronExpression: "0 9 * * *", timezone: "UTC", enabled: true } },
      { id: "t-sched-other", workflowId: "wf-sched-1", type: "schedule_trigger", name: "Other Schedule", position: { x: 0, y: 200 }, data: { kind: "schedule_trigger", variableName: "schedB", cronExpression: "0 10 * * *", timezone: "UTC", enabled: true } },
    ];

    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce(nodes)
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ id: "run-sched-1", status: "running" }]);

    const fn = (executeWorkflowRun as any).fn;
    const res = await fn({
      event: { data: { runId: "run-sched-1", workflowId: "wf-sched-1", userId: "user-1" } },
      step: createStepMock(),
    });

    expect(res).toEqual({ success: true, completed: true });
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "workflow-node-skipped", nodeId: "t-sched-other" }),
    );
  });

  it("fails the workflow run immediately when user storage is full", async () => {
    const quotaModule = await import("@/lib/storage/storage-quota");
    const fullSpy = vi
      .spyOn(quotaModule, "isUserStorageFull")
      .mockResolvedValueOnce(true);

    const runRow = {
      id: "run-full-1",
      workflowId: "wf-1",
      userId: "user-1",
      status: "pending",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
    };
    mockSelectWhere
      .mockResolvedValueOnce([runRow])
      .mockResolvedValueOnce([baseWorkflow])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const fn = (executeWorkflowRun as any).fn;
    const res = await fn({
      event: { data: { runId: "run-full-1", workflowId: "wf-1", userId: "user-1" } },
      step: createStepMock(),
    });

    expect(res).toEqual({ success: false, rejected: true });
    fullSpy.mockRestore();
  });
});
