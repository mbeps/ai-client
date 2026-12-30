import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import type { WorkflowNode, WorkflowRunItem, WorkflowWithGraph } from "@/types/workflows/workflow";

const mockGetWorkflowRun = vi.hoisted(() => vi.fn());
const mockGetWorkflow = vi.hoisted(() => vi.fn());
const mockGetAttachmentUrl = vi.hoisted(() => vi.fn());
const mockApproveWorkflowRunAction = vi.hoisted(() => vi.fn());
const mockGetAttachmentArtifact = vi.hoisted(() => vi.fn());
const mockStartWorkflowRunAction = vi.hoisted(() => vi.fn());
const mockGetWorkflowRunRealtimeToken = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());

vi.mock("@/actions/workflow-runs/get-workflow-run", () => ({
  getWorkflowRun: mockGetWorkflowRun,
}));
vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: mockGetWorkflow,
}));
vi.mock("@/actions/attachments/get-attachment-url", () => ({
  getAttachmentUrl: mockGetAttachmentUrl,
}));
vi.mock("@/actions/workflow-runs/approve-workflow-run", () => ({
  approveWorkflowRunAction: mockApproveWorkflowRunAction,
}));
vi.mock("@/actions/attachments/get-attachment-artifact", () => ({
  getAttachmentArtifact: mockGetAttachmentArtifact,
}));
vi.mock("@/actions/workflow-runs/start-workflow-run", () => ({
  startWorkflowRunAction: mockStartWorkflowRunAction,
}));
vi.mock("@/actions/workflow-runs/get-workflow-run-realtime-token", () => ({
  getWorkflowRunRealtimeToken: mockGetWorkflowRunRealtimeToken,
}));
const mockRealtimeState = vi.hoisted(() => ({
  messages: { all: [] as Array<{ data?: unknown }> },
  error: null as unknown,
  connectionStatus: "closed" as string,
  lastOptions: null as null | { token?: () => Promise<unknown>; channel?: unknown },
}));
const mockHandleApiError = vi.hoisted(() => vi.fn());

vi.mock("inngest/react", () => ({
  useRealtime: (opts: { token?: () => Promise<unknown>; channel?: unknown }) => {
    mockRealtimeState.lastOptions = opts;
    return mockRealtimeState;
  },
}));
vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({ handleApiError: mockHandleApiError }),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: mockToastSuccess },
}));

import { useWorkflowRunArtifacts } from "@/components/workflows/run/use-workflow-run-artifacts";
import { useWorkflowRunData } from "@/components/workflows/run/use-workflow-run-data";
import { useWorkflowRunStream } from "@/components/workflows/run/use-workflow-run-stream";

describe("Workflow Run Hooks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRealtimeState.messages = { all: [] };
    mockRealtimeState.error = null;
    mockRealtimeState.connectionStatus = "closed";
  });

  it("useWorkflowRunData exposes loadError with retryLoad and guards optimistic status updates", async () => {
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Load boom" },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBe("Load boom");

    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-1",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n1",
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [{ id: "n1", type: "ai_step", name: "Step 1", position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      },
    });

    await act(async () => {
      await result.current.retryLoad();
    });

    expect(result.current.loadError).toBeNull();
    expect(result.current.run?.status).toBe("awaiting_review");

    // Simulate stream moving status to "completed" while approveWorkflowRunAction is in flight
    let resolveApproval!: (v: { ok: true; value: { ok: true } }) => void;
    mockApproveWorkflowRunAction.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveApproval = resolve;
      }),
    );

    const submitPromise = result.current.handleSubmitReview(true, "looks good");
    act(() => {
      result.current.setRun((prev) =>
        prev ? { ...prev, status: "completed", currentNodeId: null } : prev,
      );
    });
    await act(async () => {
      resolveApproval({ ok: true, value: { ok: true } });
      await submitPromise;
    });

    // Status should stay "completed" rather than reverting to "running"
    expect(result.current.run?.status).toBe("completed");
  });

  it("useWorkflowRunData sends stopRun: true only for tool Reject & Stop and refetches missing gateId", async () => {
    mockGetWorkflowRun
      .mockResolvedValueOnce({
        ok: true,
        value: {
          id: "run-tool",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "awaiting_tool_approval",
          currentNodeId: "n1",
          dryRun: false,
          initialData: {},
          nodeStates: {
            n1: {
              status: "awaiting_tool_approval",
              pendingToolApprovals: [
                {
                  approvalId: "app-1",
                  toolCallId: "tc-1",
                  toolName: "echo",
                  serverName: "Mock",
                  args: {},
                  signature: "sig-1",
                },
              ],
            },
          },
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          id: "run-tool",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "awaiting_tool_approval",
          currentNodeId: "n1",
          dryRun: false,
          initialData: {},
          nodeStates: {
            n1: {
              status: "awaiting_tool_approval",
              gateId: "gate-refetched",
              pendingToolApprovals: [
                {
                  approvalId: "app-1",
                  toolCallId: "tc-1",
                  toolName: "echo",
                  serverName: "Mock",
                  args: {},
                  signature: "sig-1",
                },
              ],
            },
          },
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [{ id: "n1", type: "ai_step", name: "Step 1", position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      },
    });
    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: true,
      value: { success: true },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-tool"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.handleSubmitToolDecisions(false, { "app-1": false });
    });

    expect(mockGetWorkflowRun).toHaveBeenCalledTimes(2);
    expect(mockApproveWorkflowRunAction).toHaveBeenCalledWith({
      runId: "run-tool",
      nodeId: "n1",
      gateId: "gate-refetched",
      approved: false,
      stopRun: true,
      feedback: undefined,
      userInput: undefined,
      toolDecisions: [{ approvalId: "app-1", approved: false }],
    });
  });

  it("useWorkflowRunData keeps current state when legacy tool gate refetch fails", async () => {
    mockGetWorkflowRun
      .mockResolvedValueOnce({
        ok: true,
        value: {
          id: "run-tool-fail",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "awaiting_tool_approval",
          currentNodeId: "n1",
          dryRun: false,
          initialData: {},
          nodeStates: {
            n1: {
              status: "awaiting_tool_approval",
              pendingToolApprovals: [],
            },
          },
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.CONFLICT, message: "stale" },
      });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [{ id: "n1", type: "ai_step", name: "Step 1", position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      },
    });
    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: true,
      value: { success: true },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-tool-fail"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.handleSubmitToolDecisions(true, {});
    });

    expect(mockGetWorkflowRun).toHaveBeenCalledTimes(2);
    expect(mockApproveWorkflowRunAction).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: "run-tool-fail",
        nodeId: "n1",
        gateId: undefined,
        approved: true,
      }),
    );
  });

  it("useWorkflowRunData treats non-object spec.elements as having no interactive UI gate", async () => {
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-ui-null-elements",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n1",
        dryRun: false,
        initialData: {},
        nodeStates: {
          n1: {
            status: "awaiting_review",
            reviewPhase: "after",
            gateId: "gate-1",
            artifact: {
              id: "art-1",
              type: "ui",
              title: "UI",
              content: JSON.stringify({ root: "r", elements: null }),
            },
          },
        },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [{ id: "n1", type: "ai_step", name: "Step 1", position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-ui-null-elements"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasInteractiveUiGate).toBe(false);
  });

  it("useWorkflowRunArtifacts prioritizes node outputAttachmentId over shared fallback and clears loading on cached/empty selection", async () => {
    const nodes: WorkflowNode[] = [
      {
        id: "n1",
        type: "ai_step",
        name: "Step 1",
        position: { x: 0, y: 0 },
        data: { kind: "ai_step", variableName: "s1", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false },
      },
      {
        id: "n2",
        type: "ai_step",
        name: "Step 2",
        position: { x: 200, y: 0 },
        data: { kind: "ai_step", variableName: "s2", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false },
      },
    ];
    mockGetAttachmentArtifact.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "att-n2",
        type: "spreadsheet",
        title: "Step 2 File",
        content: "{}",
      },
    });

    const { result, rerender } = renderHook(
      ({ selectedNodeId }) =>
        useWorkflowRunArtifacts({
          selectedNodeId,
          nodes,
          sharedCanvas: true,
          nodeStates: {
            n1: {
              status: "completed",
              artifact: {
                id: "art-n1",
                type: "markdown",
                title: "Step 1 Doc",
                content: "hi",
              },
            },
            n2: {
              status: "completed",
              outputAttachmentId: "att-n2",
            },
          },
        }),
      { initialProps: { selectedNodeId: "n2" as string | null } },
    );

    await waitFor(() =>
      expect(result.current.currentArtifact?.title).toBe("Step 2 - Step 2 File"),
    );

    rerender({ selectedNodeId: "n1" });
    expect(result.current.isLoadingArtifact).toBe(false);
    expect(result.current.currentArtifact?.title).toBe("Step 1 - Step 1 Doc");

    rerender({ selectedNodeId: "n2" });
    expect(result.current.isLoadingArtifact).toBe(false);
  });

  it("useWorkflowRunStream clears started flag when startWorkflowRunAction fails and retries via retryStart", async () => {
    const run: WorkflowRunItem = {
      id: "run-start",
      workflowId: "wf-1",
      userId: "u-1",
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
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const workflow = {
      id: "wf-1",
      nodes: [],
      edges: [],
    } as unknown as WorkflowWithGraph;

    mockStartWorkflowRunAction
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INTERNAL, message: "Dispatch failed" },
      })
      .mockResolvedValueOnce({ ok: true, value: { started: true } });

    const { result } = renderHook(() =>
      useWorkflowRunStream({
        runId: "run-start",
        run,
        workflow,
        setRun: vi.fn(),
        setNodeStates: vi.fn(),
        setSelectedNodeId: vi.fn(),
        loadAttachmentUrls: vi.fn(),
      }),
    );

    await waitFor(() =>
      expect(result.current.streamError).toBe("Dispatch failed"),
    );

    act(() => {
      result.current.retryStart();
    });

    await waitFor(() => expect(result.current.streamError).toBeNull());
    expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(2);
  });

  it("useWorkflowRunStream resets streamError and auto-start refs when runId changes without unmounting", async () => {
    const makePendingRun = (id: string): WorkflowRunItem => ({
      id,
      workflowId: "wf-1",
      userId: "u-1",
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
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const workflow = {
      id: "wf-1",
      nodes: [],
      edges: [],
    } as unknown as WorkflowWithGraph;

    mockStartWorkflowRunAction
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INTERNAL, message: "First run failed" },
      })
      .mockResolvedValueOnce({ ok: true, value: { started: true } });

    const { result, rerender } = renderHook(
      ({ runId, run }) =>
        useWorkflowRunStream({
          runId,
          run,
          workflow,
          setRun: vi.fn(),
          setNodeStates: vi.fn(),
          setSelectedNodeId: vi.fn(),
          loadAttachmentUrls: vi.fn(),
        }),
      {
        initialProps: {
          runId: "run-a",
          run: makePendingRun("run-a"),
        },
      },
    );

    await waitFor(() =>
      expect(result.current.streamError).toBe("First run failed"),
    );
    expect(mockStartWorkflowRunAction).toHaveBeenCalledWith("run-a");

    // Switch to a different runId without unmounting
    rerender({
      runId: "run-b",
      run: makePendingRun("run-b"),
    });

    await waitFor(() => expect(result.current.streamError).toBeNull());
    await waitFor(() =>
      expect(mockStartWorkflowRunAction).toHaveBeenCalledWith("run-b"),
    );
    expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(2);
  });

  it("useWorkflowRunStream ignores stale startWorkflowRunAction failures and stale run objects after runId changes", async () => {
    const makePendingRun = (id: string): WorkflowRunItem => ({
      id,
      workflowId: "wf-1",
      userId: "u-1",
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
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const workflow = {
      id: "wf-1",
      nodes: [],
      edges: [],
    } as unknown as WorkflowWithGraph;

    let resolveRunA!: (v: {
      ok: false;
      error: { code: string; message: string };
    }) => void;
    mockStartWorkflowRunAction
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRunA = resolve;
        }),
      )
      .mockResolvedValueOnce({ ok: true, value: { started: true } });

    const runA = makePendingRun("run-a");
    const { result, rerender } = renderHook(
      ({ runId, run }) =>
        useWorkflowRunStream({
          runId,
          run,
          workflow,
          setRun: vi.fn(),
          setNodeStates: vi.fn(),
          setSelectedNodeId: vi.fn(),
          loadAttachmentUrls: vi.fn(),
        }),
      {
        initialProps: {
          runId: "run-a",
          run: runA,
        },
      },
    );

    expect(mockStartWorkflowRunAction).toHaveBeenCalledWith("run-a");
    expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(1);

    // Switch runId to run-b while run prop still holds stale run-a
    rerender({ runId: "run-b", run: runA });
    expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(1);

    // Once run-b finishes loading, auto-start triggers for run-b
    rerender({ runId: "run-b", run: makePendingRun("run-b") });
    await waitFor(() =>
      expect(mockStartWorkflowRunAction).toHaveBeenCalledWith("run-b"),
    );
    expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(2);

    // Late failure from run-a must not overwrite run-b's streamError
    await act(async () => {
      resolveRunA({
        ok: false,
        error: { code: ERROR_CODE.INTERNAL, message: "Stale run-a failure" },
      });
    });
    expect(result.current.streamError).toBeNull();
  });

  it("useWorkflowRunData ignores out-of-order responses when runId changes mid-load", async () => {
    let resolveFirst!: (val: unknown) => void;
    mockGetWorkflowRun
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce({
        ok: true,
        value: {
          id: "run-2",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "completed",
          currentNodeId: null,
          dryRun: false,
          initialData: {},
          nodeStates: {},
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: { id: "wf-1", nodes: [], edges: [] },
    });

    const { result, rerender } = renderHook(
      ({ id }) => useWorkflowRunData(id),
      { initialProps: { id: "run-1" } },
    );

    rerender({ id: "run-2" });
    await waitFor(() => expect(result.current.run?.id).toBe("run-2"));

    await act(async () => {
      resolveFirst({
        ok: true,
        value: {
          id: "run-1",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "failed",
          currentNodeId: null,
          dryRun: false,
          initialData: {},
          nodeStates: {},
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: "Stale failure",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    });

    expect(result.current.run?.id).toBe("run-2");
    expect(result.current.run?.status).toBe("completed");
  });

  it("useWorkflowRunStream deduplicates messages by WeakSet identity, forwards event.code, and reconciles from DB on error", async () => {
    const runningRun: WorkflowRunItem = {
      id: "run-ws",
      workflowId: "wf-1",
      userId: "u-1",
      triggerType: "manual",
      status: "running",
      currentNodeId: "n1",
      dryRun: false,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const workflow = {
      id: "wf-1",
      nodes: [],
      edges: [],
    } as unknown as WorkflowWithGraph;

    const setRun = vi.fn();
    const setNodeStates = vi.fn();
    const setSelectedNodeId = vi.fn();
    const loadAttachmentUrls = vi.fn();

    const msgObj = {
      data: {
        type: "error",
        nodeId: "n1",
        message: "Rate limited",
        code: ERROR_CODE.RATE_LIMIT,
      },
    };
    mockRealtimeState.messages = { all: [msgObj] };

    const { rerender, result } = renderHook(
      ({ messages }) => {
        mockRealtimeState.messages = messages;
        return useWorkflowRunStream({
          runId: "run-ws",
          run: runningRun,
          workflow,
          setRun,
          setNodeStates,
          setSelectedNodeId,
          loadAttachmentUrls,
        });
      },
      { initialProps: { messages: { all: [msgObj] } } },
    );

    expect(mockHandleApiError).toHaveBeenCalledTimes(1);
    expect(mockHandleApiError).toHaveBeenCalledWith({
      code: ERROR_CODE.RATE_LIMIT,
      message: "Rate limited",
    });

    // Re-rendering with the exact same message object reference does not re-process it
    rerender({ messages: { all: [msgObj] } });
    expect(mockHandleApiError).toHaveBeenCalledTimes(1);

    // Realtime error triggers DB reconciliation fallback
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-ws",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "completed",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: { n1: { status: "completed" } },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: ["att-out-1"],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockRealtimeState.error = new Error("SSE dropped");
    rerender({ messages: { all: [msgObj] } });

    await waitFor(() =>
      expect(loadAttachmentUrls).toHaveBeenCalledWith(["att-out-1"]),
    );
    expect(result.current.streamError).toBe("Rate limited");
  });

  it("useWorkflowRunData passes gateId and userInput and keeps a stable StateStore per gateId", async () => {
    const uiSpec = JSON.stringify({
      root: "form",
      state: { note: "initial" },
      elements: {
        form: {
          type: "Stack",
          props: { direction: "vertical" },
          children: ["note", "submit"],
        },
        note: { type: "Input", props: { label: "Note" } },
        submit: {
          type: "Button",
          props: { label: "Submit" },
          on: {
            press: {
              action: "submitWorkflowInput",
              params: { decision: "approve" },
            },
          },
        },
      },
    });
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-gate",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n-ui",
        dryRun: false,
        initialData: {},
        nodeStates: {
          "n-ui": {
            status: "awaiting_review",
            reviewPhase: "after",
            gateId: "gate-1",
            artifact: {
              id: "art-ui-1",
              type: "ui",
              title: "Review Form",
              content: uiSpec,
            },
          },
        },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [
          {
            id: "n-ui",
            type: "render_ui",
            name: "Review Form",
            position: { x: 0, y: 0 },
            data: {
              kind: "render_ui",
              variableName: "reviewForm",
              templateName: "approval",
              stateBindings: [],
              waitForInput: true,
            },
          },
        ],
        edges: [],
      },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-gate"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.hasInteractiveUiGate).toBe(true);
    expect(result.current.workflowGate?.active).toBe(true);
    expect(result.current.workflowGate?.activeArtifactId).toBe("art-ui-1");
    const firstStore = result.current.workflowGate?.stateStore;
    expect(firstStore).toBeDefined();

    // Mutating the shared store persists across unrelated nodeStates updates
    act(() => {
      firstStore?.set("/note", "edited-value");
      result.current.setNodeStates((prev) => ({ ...prev }));
    });
    expect(result.current.workflowGate?.stateStore).toBe(firstStore);
    expect(result.current.workflowGate?.stateStore?.getSnapshot()).toEqual({
      note: "edited-value",
    });

    // Submitting via workflowGate forwards gateId + edited userInput
    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: true,
      value: { success: true },
    });
    await act(async () => {
      await result.current.workflowGate?.onSubmit("approve", {
        note: "edited-value",
      });
    });
    expect(mockApproveWorkflowRunAction).toHaveBeenCalledWith({
      runId: "run-gate",
      nodeId: "n-ui",
      gateId: "gate-1",
      approved: true,
      feedback: undefined,
      userInput: { note: "edited-value" },
      toolDecisions: undefined,
    });
  });

  it("useWorkflowRunData treats read-only UI artifacts without submitWorkflowInput as standard review gates", async () => {
    const readOnlySpec = JSON.stringify({
      root: "summary",
      state: { total: 42 },
      elements: {
        summary: { type: "Text", props: { content: "Read-only dashboard" } },
      },
    });
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-readonly-ui",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n-ai",
        dryRun: false,
        initialData: {},
        nodeStates: {
          "n-ai": {
            status: "awaiting_review",
            reviewPhase: "after",
            gateId: "gate-ro",
            artifact: {
              id: "art-ui-ro",
              type: "ui",
              title: "Summary Dashboard",
              content: readOnlySpec,
            },
          },
        },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        nodes: [
          {
            id: "n-ai",
            type: "ai_step",
            name: "Dashboard Step",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "dashboard",
              prompt: "Build summary",
              requiresReview: true,
              reviewTiming: "after",
            },
          },
        ],
        edges: [],
      },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-readonly-ui"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.hasInteractiveUiGate).toBe(false);
    expect(result.current.workflowGate?.active).toBe(true);
    expect(result.current.workflowGate?.activeArtifactId).toBeNull();
    expect(result.current.workflowGate?.stateStore).toBeUndefined();
  });

  it("useWorkflowRunData preserves StateStore on initial SSE-to-DB gateId backfill and recreates on new gateId", async () => {
    const uiSpec = JSON.stringify({
      root: "form",
      state: { note: "initial" },
      elements: {
        form: { type: "Stack", props: {}, children: ["note", "submit"] },
        note: { type: "Input", props: { label: "Note" } },
        submit: {
          type: "Button",
          props: { label: "Submit" },
          on: { press: { action: "submitWorkflowInput", params: {} } },
        },
      },
    });
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-backfill",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n-ui",
        dryRun: false,
        initialData: {},
        nodeStates: {
          "n-ui": {
            status: "awaiting_review",
            reviewPhase: "after",
            artifact: {
              id: "art-ui-bf",
              type: "ui",
              title: "Form",
              content: uiSpec,
            },
          },
        },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: { id: "wf-1", nodes: [], edges: [] },
    });

    const { result } = renderHook(() => useWorkflowRunData("run-backfill"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const firstStore = result.current.workflowGate?.stateStore;
    expect(firstStore).toBeDefined();

    act(() => {
      firstStore?.set("/note", "unsaved-typing");
      result.current.setNodeStates((prev) => ({
        ...prev,
        "n-ui": { ...prev["n-ui"], gateId: "gate-uuid-1" },
      }));
    });

    expect(result.current.workflowGate?.stateStore).toBe(firstStore);
    expect(result.current.workflowGate?.stateStore?.getSnapshot()).toEqual({
      note: "unsaved-typing",
    });

    // A genuine new gateId on the same node recreates the store
    act(() => {
      result.current.setNodeStates((prev) => ({
        ...prev,
        "n-ui": { ...prev["n-ui"], gateId: "gate-uuid-2" },
      }));
    });

    expect(result.current.workflowGate?.stateStore).not.toBe(firstStore);
    expect(result.current.workflowGate?.stateStore?.getSnapshot()).toEqual({
      note: "initial",
    });

    // Error toast path and tool decisions forwarding
    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Approval failed" },
    });
    await act(async () => {
      await result.current.handleSubmitToolDecisions(true, { "ap-1": false });
    });
    expect(mockToastError).toHaveBeenCalledWith("Approval failed");
  });

  it("useWorkflowRunStream opens artifact pane and stores gateId on after review-required event", () => {
    const setRun = vi.fn();
    const setNodeStates = vi.fn();
    const setSelectedNodeId = vi.fn();
    const setIsArtifactOpen = vi.fn();

    const msgObj = {
      data: {
        type: "workflow-review-required",
        runId: "run-rev",
        nodeId: "n-ui",
        reviewPhase: "after",
        gateId: "gate-sse-1",
      },
    };
    mockRealtimeState.messages = { all: [msgObj] };

    renderHook(() =>
      useWorkflowRunStream({
        runId: "run-rev",
        run: {
          id: "run-rev",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "running",
          currentNodeId: "n-ui",
          dryRun: false,
          initialData: {},
          nodeStates: {},
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        workflow: { id: "wf-1", nodes: [], edges: [] } as unknown as WorkflowWithGraph,
        setRun,
        setNodeStates,
        setSelectedNodeId,
        setIsArtifactOpen,
        loadAttachmentUrls: vi.fn(),
      }),
    );

    expect(setSelectedNodeId).toHaveBeenCalledWith("n-ui");
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);
    const updater = setNodeStates.mock.calls[0]?.[0];
    expect(updater({})).toEqual({
      "n-ui": {
        status: "awaiting_review",
        reviewPhase: "after",
        gateId: "gate-sse-1",
      },
    });
  });

  it("useWorkflowRunData covers loadAttachmentUrls, workflow load errors, catch path, completed artifact auto-select, and empty submit guard", async () => {
    // 1. Empty run submit guard & NOT_FOUND run returns no loadError
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not found" },
    });
    const { result, rerender } = renderHook(({ id }) => useWorkflowRunData(id), {
      initialProps: { id: "run-nf" },
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBeNull();
    await act(async () => {
      await result.current.handleSubmitReview(true);
    });
    expect(mockApproveWorkflowRunAction).not.toHaveBeenCalled();

    // 2. Workflow load non-NOT_FOUND error
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-wferr",
        workflowId: "wf-err",
        userId: "u-1",
        triggerType: "manual",
        status: "running",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "WF error" },
    });
    rerender({ id: "run-wferr" });
    await waitFor(() => expect(result.current.loadError).toBe("WF error"));

    // 3. Thrown exception in loadRunData
    mockGetWorkflowRun.mockRejectedValueOnce(new Error("Boom catch"));
    await act(async () => {
      await result.current.retryLoad();
    });
    expect(result.current.loadError).toBe("Boom catch");

    // 4. Completed run selects last artifact node and loads attachment URLs (including failed/rejected)
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "run-done",
        workflowId: "wf-done",
        userId: "u-1",
        triggerType: "manual",
        status: "completed",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {
          n1: { status: "completed", artifact: { id: "a1", type: "markdown", title: "A1", content: "hi" } },
          n2: { status: "completed" },
        },
        contextData: {},
        inputAttachmentIds: ["att-ok"],
        outputAttachmentIds: ["att-fail"],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-done",
        nodes: [
          { id: "n1", type: "ai_step", name: "N1", position: { x: 0, y: 0 }, data: {} },
          { id: "n2", type: "ai_step", name: "N2", position: { x: 100, y: 0 }, data: {} },
        ],
        edges: [],
      },
    });
    mockGetAttachmentUrl
      .mockResolvedValueOnce({ ok: true, value: { url: "/u1", name: "file1.txt" } })
      .mockResolvedValueOnce({ ok: false, error: { code: ERROR_CODE.INTERNAL, message: "err" } });

    rerender({ id: "run-done" });
    await waitFor(() => expect(result.current.selectedNodeId).toBe("n1"));
    await waitFor(() =>
      expect(result.current.attachmentMeta).toEqual({
        "att-ok": { url: "/u1", name: "file1.txt" },
      }),
    );
  });

  it("useWorkflowRunStream handles all event reducer branches, rejected start, polling reconciliation, and stream error fallback", async () => {
    const setRun = vi.fn();
    const setNodeStates = vi.fn();
    const setSelectedNodeId = vi.fn();
    const setIsArtifactOpen = vi.fn();
    const loadAttachmentUrls = vi.fn().mockResolvedValue(undefined);

    const events = [
      null,
      { data: { type: "workflow-start" } },
      { data: { type: "workflow-node-start", nodeId: "n1" } },
      { data: { type: "workflow-node-skipped", nodeId: "n2" } },
      { data: { type: "tool-call", toolCallId: "tc1", toolName: "t", args: {} } },
      { data: { type: "tool-result", toolCallId: "tc1", result: { ok: true } } },
      { data: { type: "workflow-tool-approval-required", nodeId: "n1", approvals: [] } },
      { data: { type: "workflow-node-complete", nodeId: "n1", state: { status: "completed" }, outputAttachmentIds: ["att-1"] } },
      { data: { type: "workflow-complete", outputAttachmentIds: ["att-final"] } },
      { data: { type: "error", message: "Plain error" } },
    ];
    mockRealtimeState.messages = { all: events as Array<{ data?: unknown }> };
    mockRealtimeState.connectionStatus = "open";
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: {
        id: "run-all",
        workflowId: "wf-1",
        userId: "u-1",
        triggerType: "manual",
        status: "failed",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: "DB failed",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockStartWorkflowRunAction.mockRejectedValueOnce(new Error("Start rejected"));

    const { result } = renderHook(() =>
      useWorkflowRunStream({
        runId: "run-all",
        run: {
          id: "run-all",
          workflowId: "wf-1",
          userId: "u-1",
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
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        workflow: { id: "wf-1", nodes: [], edges: [] } as unknown as WorkflowWithGraph,
        setRun,
        setNodeStates,
        setSelectedNodeId,
        setIsArtifactOpen,
        loadAttachmentUrls,
      }),
    );

    // Execute every updater passed to setRun and setNodeStates to verify both prev and null branches
    for (const call of setRun.mock.calls) {
      const fn = call[0];
      if (typeof fn === "function") {
        fn(null);
        fn({
          id: "run-all",
          workflowId: "wf-1",
          userId: "u-1",
          triggerType: "manual",
          status: "running",
          currentNodeId: "n1",
          dryRun: false,
          initialData: {},
          nodeStates: {},
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
          errorMessage: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
    }
    for (const call of setNodeStates.mock.calls) {
      const fn = call[0];
      if (typeof fn === "function") {
        fn({});
      }
    }

    await waitFor(() => expect(loadAttachmentUrls).toHaveBeenCalledWith(["att-1"]));
    expect(loadAttachmentUrls).toHaveBeenCalledWith(["att-final"]);
    expect(mockToastSuccess).toHaveBeenCalledWith("Workflow run completed");
    expect(result.current.streamError).toBeDefined();
  });

  it("useWorkflowRunData covers fallback messages, reject, unmounts, and empty spec elements", async () => {
    // 1. Empty error message on getWorkflowRun
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "" },
    });
    const { result: r1 } = renderHook(() => useWorkflowRunData("r-err-1"));
    await waitFor(() => expect(r1.current.isLoading).toBe(false));
    expect(r1.current.loadError).toBe("Failed to load workflow run");

    // 2. Empty error message on getWorkflow
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "r-err-2",
        workflowId: "wf-2",
        userId: "u-1",
        triggerType: "manual",
        status: "running",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "" },
    });
    const { result: r2 } = renderHook(() => useWorkflowRunData("r-err-2"));
    await waitFor(() => expect(r2.current.isLoading).toBe(false));
    expect(r2.current.loadError).toBe("Failed to load workflow");

    // 3. NOT_FOUND on getWorkflow leaves workflow null with no loadError
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "r-nf-wf",
        workflowId: "wf-missing",
        userId: "u-1",
        triggerType: "manual",
        status: "running",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not found" },
    });
    const { result: r3 } = renderHook(() => useWorkflowRunData("r-nf-wf"));
    await waitFor(() => expect(r3.current.isLoading).toBe(false));
    expect(r3.current.workflow).toBeNull();
    expect(r3.current.loadError).toBeNull();

    // 4. Non-Error throw in getWorkflowRun
    mockGetWorkflowRun.mockRejectedValueOnce("string-boom");
    const { result: r4 } = renderHook(() => useWorkflowRunData("r-throw"));
    await waitFor(() => expect(r4.current.isLoading).toBe(false));
    expect(r4.current.loadError).toBe("Failed to load workflow run");

    // 5. Reject approval with empty error message, then succeed with reject
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "r-rej",
        workflowId: "wf-rej",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n1",
        dryRun: false,
        initialData: {},
        nodeStates: {
          n1: {
            status: "awaiting_review",
            reviewPhase: "after",
            artifact: {
              id: "art-1",
              type: "ui",
              title: "Form",
              content: JSON.stringify({ root: "r", elements: null }),
            },
          },
        },
        contextData: {},
        inputAttachmentIds: ["a1"],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: { id: "wf-rej", nodes: [{ id: "n1", type: "ai_step", name: "N1", position: { x: 0, y: 0 }, data: {} }], edges: [] },
    });
    let resolveAtt!: (v: unknown) => void;
    mockGetAttachmentUrl.mockReturnValueOnce(new Promise((r) => { resolveAtt = r; }));
    const { result: r5, unmount: unmount5 } = renderHook(() => useWorkflowRunData("r-rej"));
    await waitFor(() => expect(r5.current.isLoading).toBe(false));
    expect(r5.current.hasInteractiveUiGate).toBe(false);

    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "" },
    });
    await act(async () => {
      await r5.current.handleSubmitReview(false);
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to submit approval");

    mockApproveWorkflowRunAction.mockResolvedValueOnce({ ok: true, value: { ok: true } });
    await act(async () => {
      await r5.current.handleSubmitReview(false);
    });
    expect(r5.current.run?.status).toBe("failed");
    expect(mockToastSuccess).toHaveBeenCalledWith("Run rejected and stopped");

    // Trigger setRun(null) path when approving after run cleared
    mockApproveWorkflowRunAction.mockResolvedValueOnce({ ok: true, value: { ok: true } });
    await act(async () => {
      const p = r5.current.handleSubmitReview(true);
      r5.current.setRun(null);
      await p;
    });

    unmount5();
    resolveAtt({ ok: false });
    await Promise.resolve();

    // 6. Unmount before getWorkflow resolves + before getWorkflowRun rejects
    let resolveWf!: (v: unknown) => void;
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "r-unm",
        workflowId: "wf-unm",
        userId: "u-1",
        triggerType: "manual",
        status: "running",
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockReturnValueOnce(new Promise((r) => { resolveWf = r; }));
    const { unmount: unmount6 } = renderHook(() => useWorkflowRunData("r-unm"));
    await waitFor(() => expect(mockGetWorkflow).toHaveBeenCalledWith("wf-unm"));
    unmount6();
    resolveWf({ ok: true, value: { id: "wf-unm", nodes: [], edges: [] } });
    await new Promise((r) => setTimeout(r, 0));

    let rejectRun!: (e: unknown) => void;
    mockGetWorkflowRun.mockReturnValueOnce(new Promise((_, rej) => { rejectRun = rej; }));
    const { unmount: unmount7 } = renderHook(() => useWorkflowRunData("r-unm2"));
    unmount7();
    rejectRun(new Error("late"));
    await Promise.resolve();

    // 7. Interactive UI gate with spec missing `state` defaults to {}
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "r-nostate",
        workflowId: "wf-ns",
        userId: "u-1",
        triggerType: "manual",
        status: "awaiting_review",
        currentNodeId: "n1",
        dryRun: false,
        initialData: {},
        nodeStates: {
          n1: {
            status: "awaiting_review",
            reviewPhase: "after",
            artifact: {
              id: "art-ns",
              type: "ui",
              title: "Form",
              content: JSON.stringify({
                root: "btn",
                elements: {
                  btn: {
                    type: "Button",
                    props: { label: "Go" },
                    on: { press: { action: "submitWorkflowInput" } },
                  },
                },
              }),
            },
          },
        },
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: { id: "wf-ns", nodes: [{ id: "n1", type: "ai_step", name: "N1", position: { x: 0, y: 0 }, data: {} }], edges: [] },
    });
    const { result: r8 } = renderHook(() => useWorkflowRunData("r-nostate"));
    await waitFor(() => expect(r8.current.isLoading).toBe(false));
    expect(r8.current.hasInteractiveUiGate).toBe(true);
  });

  it("useWorkflowRunStream covers fetchToken, startRun rejection, retryStart guard, reconciliation, and event edge cases", async () => {
    const baseRun: WorkflowRunItem = {
      id: "run-s",
      workflowId: "wf-1",
      userId: "u-1",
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
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const wf = { id: "wf-1", nodes: [], edges: [] } as unknown as WorkflowWithGraph;
    const setRun = vi.fn();
    const setNodeStates = vi.fn();
    const setSelectedNodeId = vi.fn();
    const loadAttachmentUrls = vi.fn().mockResolvedValue(undefined);

    // 1. startRun rejected with non-Error, then retryStart succeeds
    mockStartWorkflowRunAction.mockRejectedValueOnce("start-fail");
    const { result, rerender } = renderHook(
      (props: { runId: string; run: WorkflowRunItem | null; wf: WorkflowWithGraph | null }) =>
        useWorkflowRunStream({
          runId: props.runId,
          run: props.run,
          workflow: props.wf,
          setRun,
          setNodeStates,
          setSelectedNodeId,
          loadAttachmentUrls,
        }),
      { initialProps: { runId: "run-s", run: baseRun, wf } },
    );
    await waitFor(() => expect(result.current.streamError).toBe("Failed to start workflow run"));

    // fetchToken error & ok
    mockGetWorkflowRunRealtimeToken.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "tok-err" },
    });
    await expect(mockRealtimeState.lastOptions?.token?.()).rejects.toThrow("tok-err");
    mockGetWorkflowRunRealtimeToken.mockResolvedValueOnce({ ok: true, value: { token: "t1" } });
    await expect(mockRealtimeState.lastOptions?.token?.()).resolves.toEqual({ token: "t1" });

    // retryStart when valid & double-call guard
    let resolveStart!: (v: unknown) => void;
    mockStartWorkflowRunAction.mockReturnValueOnce(new Promise((r) => { resolveStart = r; }));
    act(() => {
      result.current.retryStart();
      result.current.retryStart();
    });
    resolveStart({ ok: true, value: { ok: true } });
    await Promise.resolve();

    // retryStart guard when status !== pending
    rerender({ runId: "run-s", run: { ...baseRun, status: "awaiting_review" }, wf });
    act(() => result.current.retryStart());

    // awaiting_tool_approval status + events without nodeId/data/attachments
    mockRealtimeState.messages = {
      all: [
        { data: undefined },
        { data: { type: "tool-call", toolCallId: "t1", toolName: "s", args: {} } },
        { data: { type: "tool-result", toolCallId: "t1", toolName: "s", result: {} } },
        { data: { type: "error", message: "no-node" } },
        { data: { type: "workflow-review-required", nodeId: "n1", reviewPhase: "before" } },
        { data: { type: "workflow-node-complete", nodeId: "n1", state: { status: "completed" } } },
      ],
    };
    rerender({ runId: "run-s", run: { ...baseRun, status: "awaiting_tool_approval" }, wf });

    // Reconcile on open + error with non-Error object + !res.ok
    mockGetWorkflowRun.mockResolvedValueOnce({ ok: false, error: { code: ERROR_CODE.INTERNAL, message: "x" } });
    mockRealtimeState.connectionStatus = "open";
    mockRealtimeState.error = "raw-stream-error";
    rerender({ runId: "run-s", run: { ...baseRun, status: "running" }, wf });
    await waitFor(() => expect(result.current.streamError).toBe("Workflow stream error"));

    // Invoke all setRun updaters to cover both null and non-null branches on workflow-review-required
    for (const call of setRun.mock.calls) {
      const fn = call[0];
      if (typeof fn === "function") {
        fn(null);
        fn(baseRun);
      }
    }

    // Reconcile returns false when status is still running
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { ...baseRun, status: "running" },
    });
    mockRealtimeState.error = new Error("still-running-err");
    rerender({ runId: "run-s", run: { ...baseRun, status: "running" }, wf });
    await waitFor(() => expect(result.current.streamError).toBe("still-running-err"));

    // startRun returns ok:false with empty message fallback
    mockRealtimeState.error = null;
    mockStartWorkflowRunAction.mockReset();
    mockStartWorkflowRunAction.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "" },
    });
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { ...baseRun, id: "run-s2", status: "pending" },
    });
    rerender({ runId: "run-s2", run: { ...baseRun, id: "run-s2", status: "pending" }, wf });
    await waitFor(() => expect(result.current.streamError).toBe("Failed to start workflow run"));

    // Empty runId hits token guard and channel undefined
    rerender({ runId: "", run: null, wf: null });
    expect(mockRealtimeState.lastOptions?.channel).toBeUndefined();
    await expect(mockRealtimeState.lastOptions?.token?.()).rejects.toThrow("No runId");

    // Change runId while startRun rejects and while reconcileFromDb is in flight
    let rejectLateStart!: (e: unknown) => void;
    mockStartWorkflowRunAction.mockReturnValueOnce(new Promise((_, rej) => { rejectLateStart = rej; }));
    let resolveLateReconcile!: (v: unknown) => void;
    mockGetWorkflowRun.mockReturnValueOnce(new Promise((r) => { resolveLateReconcile = r; }));
    mockRealtimeState.connectionStatus = "open";
    rerender({ runId: "run-s3", run: { ...baseRun, id: "run-s3", status: "pending" }, wf });
    rerender({ runId: "run-s4", run: { ...baseRun, id: "run-s4", status: "running" }, wf });
    rejectLateStart(new Error("late-start-reject"));
    resolveLateReconcile({ ok: true, value: { ...baseRun, id: "run-s3", status: "running" } });
    await new Promise((r) => setTimeout(r, 0));

    // Reconcile when runId is empty while error is set (covers L273)
    mockRealtimeState.error = new Error("empty-runid-err");
    rerender({ runId: "", run: { ...baseRun, id: "", status: "running" }, wf });
    await waitFor(() => expect(result.current.streamError).toBe("empty-runid-err"));

    // Reconcile returns completed with outputAttachmentIds (covers L283 true)
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: { ...baseRun, id: "run-c1", status: "completed", outputAttachmentIds: ["att-1"] },
    });
    mockRealtimeState.error = new Error("after-complete");
    rerender({ runId: "run-c1", run: { ...baseRun, id: "run-c1", status: "running" }, wf });
    await waitFor(() => expect(loadAttachmentUrls).toHaveBeenCalledWith(["att-1"]));

    // Reconcile returns completed with empty outputAttachmentIds (covers L283 false)
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: { ...baseRun, id: "run-c2", status: "completed", outputAttachmentIds: [] },
    });
    mockRealtimeState.error = new Error("after-complete-empty");
    rerender({ runId: "run-c2", run: { ...baseRun, id: "run-c2", status: "running" }, wf });
    await waitFor(() => expect(setRun).toHaveBeenCalled());

    // Reconcile returns failed with errorMessage (covers L289 true)
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: { ...baseRun, id: "run-f1", status: "failed", errorMessage: "db-failed" },
    });
    mockRealtimeState.error = new Error("after-fail");
    rerender({ runId: "run-f1", run: { ...baseRun, id: "run-f1", status: "running" }, wf });
    await waitFor(() => expect(result.current.streamError).toBe("db-failed"));

    // Reconcile returns failed with null errorMessage (covers L289 false)
    mockGetWorkflowRun.mockResolvedValue({
      ok: true,
      value: { ...baseRun, id: "run-f2", status: "failed", errorMessage: null },
    });
    mockRealtimeState.error = new Error("after-fail-null");
    rerender({ runId: "run-f2", run: { ...baseRun, id: "run-f2", status: "running" }, wf });
    await waitFor(() => expect(mockGetWorkflowRun).toHaveBeenCalled());

    // Interval guard when a reconcileFromDb request is still in flight (covers L320)
    vi.useFakeTimers();
    try {
      let resolveInFlight!: (v: unknown) => void;
      mockGetWorkflowRun.mockReset();
      mockGetWorkflowRun.mockReturnValue(new Promise((r) => { resolveInFlight = r; }));
      mockRealtimeState.error = null;
      mockRealtimeState.connectionStatus = "open";
      rerender({ runId: "run-p1", run: { ...baseRun, id: "run-p1", status: "running" }, wf });
      const callsBefore = mockGetWorkflowRun.mock.calls.length;
      await act(async () => {
        vi.advanceTimersByTime(15_000);
      });
      expect(mockGetWorkflowRun.mock.calls.length).toBe(callsBefore);
      await act(async () => {
        resolveInFlight({ ok: true, value: { ...baseRun, id: "run-p1", status: "running" } });
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
