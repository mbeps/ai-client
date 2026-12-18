import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { ERROR_CODE } from "@/lib/error/error-code";
import type {
  WorkflowNode,
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowWithGraph,
} from "@/types/workflows/workflow";

const mockGetWorkflowRun = vi.hoisted(() => vi.fn());
const mockGetWorkflow = vi.hoisted(() => vi.fn());
const mockGetAttachmentUrl = vi.hoisted(() => vi.fn());
const mockApproveWorkflowRunAction = vi.hoisted(() => vi.fn());
const mockGetAttachmentArtifact = vi.hoisted(() => vi.fn());
const mockStartWorkflowRunAction = vi.hoisted(() => vi.fn());
const mockGetWorkflowRunRealtimeToken = vi.hoisted(() => vi.fn());
const mockSubscribe = vi.hoisted(() => vi.fn());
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
}));
const mockHandleApiError = vi.hoisted(() => vi.fn());

vi.mock("inngest/react", () => ({
  useRealtime: (options: unknown) => {
    mockSubscribe(options);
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

function makeRun(status: WorkflowRunItem["status"]): WorkflowRunItem {
  return {
    id: "run-1",
    workflowId: "wf-1",
    userId: "u-1",
    triggerType: "manual",
    status,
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
}

const workflow = {
  id: "wf-1",
  nodes: [],
  edges: [],
} as unknown as WorkflowWithGraph;

describe("Workflow Run Hooks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRealtimeState.messages = { all: [] };
    mockRealtimeState.error = null;
    mockRealtimeState.connectionStatus = "closed";
  });

  it("reduces node progress, approval, and completion messages into visible run state", () => {
    const setSelectedNodeId = vi.fn();
    const loadAttachmentUrls = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(() => {
      const [run, setRun] = useState<WorkflowRunItem | null>(() =>
        makeRun("running"),
      );
      const [nodeStates, setNodeStates] = useState<
        Record<string, WorkflowNodeRunState>
      >({});
      useWorkflowRunStream({
        runId: "run-1",
        run,
        workflow,
        setRun,
        setNodeStates,
        setSelectedNodeId,
        loadAttachmentUrls,
      });
      return { run, nodeStates };
    });
    const publish = (...events: unknown[]) => {
      mockRealtimeState.messages = { all: events.map((data) => ({ data })) };
      rerender();
    };
    publish(
      { type: "workflow-start" },
      { type: "workflow-node-start", nodeId: "node" },
      { type: "workflow-node-skipped", nodeId: "skipped" },
    );
    expect(result.current.run).toMatchObject({
      status: "running",
      currentNodeId: "node",
    });
    expect(result.current.nodeStates.skipped.status).toBe("skipped");
    expect(setSelectedNodeId).toHaveBeenLastCalledWith("node");

    publish(
      {
        type: "tool-call",
        toolCallId: "call",
        toolName: "calculator",
        args: {},
        nodeId: "node",
      },
      {
        type: "tool-result",
        toolCallId: "call",
        toolName: "calculator",
        result: 42,
      },
    );
    expect(result.current.nodeStates.node.toolCalls).toEqual([
      expect.objectContaining({
        toolCallId: "call",
        result: 42,
        status: "complete",
      }),
    ]);
    publish({
      type: "workflow-review-required",
      nodeId: "node",
      reviewPhase: "before",
    });
    expect(result.current.run?.status).toBe("awaiting_review");
    publish({
      type: "workflow-tool-approval-required",
      nodeId: "node",
      approvals: [],
    });
    expect(result.current.run?.status).toBe("awaiting_tool_approval");
    publish(
      {
        type: "workflow-node-complete",
        nodeId: "skipped",
        state: { status: "skipped" },
      },
      {
        type: "workflow-node-complete",
        nodeId: "node",
        state: { status: "completed" },
        outputAttachmentIds: ["output"],
      },
      { type: "workflow-complete", outputAttachmentIds: ["output", "final"] },
    );
    expect(result.current.run).toMatchObject({
      status: "completed",
      currentNodeId: null,
      outputAttachmentIds: ["output", "final"],
    });
    expect(result.current.nodeStates.node.status).toBe("completed");
    expect(loadAttachmentUrls.mock.calls).toEqual([
      [["output"]],
      [["output", "final"]],
    ]);
    expect(mockToastSuccess).toHaveBeenCalledWith("Workflow run completed");
  });

  it("ignores malformed messages and orphan tool events, and records a node failure without a code", () => {
    mockRealtimeState.messages = {
      all: [
        null,
        "bad data",
        {},
        {
          data: {
            type: "tool-call",
            toolCallId: "orphan",
            toolName: "calculator",
            args: {},
          },
        },
        {
          data: {
            type: "tool-result",
            toolCallId: "orphan",
            toolName: "calculator",
            result: 42,
          },
        },
        { data: { type: "error", message: "No active node" } },
        { data: { type: "workflow-start" } },
        { data: { type: "workflow-node-start", nodeId: "node" } },
        {
          data: {
            type: "workflow-review-required",
            nodeId: "node",
            reviewPhase: "before",
          },
        },
        {
          data: {
            type: "workflow-tool-approval-required",
            nodeId: "node",
            approvals: [],
          },
        },
        { data: { type: "workflow-complete", outputAttachmentIds: [] } },
        { data: { type: "error", message: "Step failed" } },
      ] as Array<{ data?: unknown }>,
    };
    const setSelectedNodeId = vi.fn();
    const loadAttachmentUrls = vi.fn();
    const { result } = renderHook(() => {
      const [run, setRun] = useState<WorkflowRunItem | null>(null);
      const [nodeStates, setNodeStates] = useState<
        Record<string, WorkflowNodeRunState>
      >({});
      const stream = useWorkflowRunStream({
        runId: "run-1",
        run,
        workflow,
        setRun,
        setNodeStates,
        setSelectedNodeId,
        loadAttachmentUrls,
      });
      return { ...stream, run, nodeStates };
    });
    expect(result.current.streamError).toBe("Step failed");
    expect(result.current.run).toBeNull();
    expect(result.current.nodeStates).toEqual({
      node: expect.objectContaining({
        status: "failed",
        errorMessage: "Step failed",
      }),
    });
    expect(mockHandleApiError).toHaveBeenCalledWith(new Error("Step failed"));
  });

  it("marks the current run failed when a progress event reports an error", () => {
    mockRealtimeState.messages = {
      all: [{ data: { type: "error", message: "Run cancelled" } }],
    };
    const setSelectedNodeId = vi.fn();
    const loadAttachmentUrls = vi.fn();
    const { result } = renderHook(() => {
      const [run, setRun] = useState<WorkflowRunItem | null>(() =>
        makeRun("running"),
      );
      const [nodeStates, setNodeStates] = useState<
        Record<string, WorkflowNodeRunState>
      >({});
      const stream = useWorkflowRunStream({
        runId: "run-1",
        run,
        workflow,
        setRun,
        setNodeStates,
        setSelectedNodeId,
        loadAttachmentUrls,
      });
      return { ...stream, run, nodeStates };
    });
    expect(result.current.run).toMatchObject({
      id: "run-1",
      status: "failed",
      errorMessage: "Run cancelled",
    });
    expect(result.current.nodeStates).toEqual({});
  });

  it("falls back to generic errors for empty start refusals and unavailable reconciliation", async () => {
    const run = makeRun("pending");
    const callbacks = {
      setRun: vi.fn(),
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    mockStartWorkflowRunAction.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    const { result, rerender } = renderHook(() =>
      useWorkflowRunStream({ runId: run.id, run, workflow, ...callbacks }),
    );
    await waitFor(() =>
      expect(result.current.streamError).toBe("Failed to start workflow run"),
    );
    mockRealtimeState.error = "closed";
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { message: "No record" },
    });
    rerender();
    await waitFor(() =>
      expect(result.current.streamError).toBe("Workflow stream error"),
    );
    expect(callbacks.setRun).not.toHaveBeenCalled();
  });

  it("does not surface an old dispatch error or reconcile an old record after switching runs", async () => {
    const oldRun = makeRun("pending");
    const newRun = { ...makeRun("running"), id: "run-2" };
    const callbacks = {
      setRun: vi.fn(),
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    let rejectStart!: (reason: unknown) => void;
    let finishLookup!: (value: unknown) => void;
    mockStartWorkflowRunAction.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectStart = reject;
        }),
    );
    mockGetWorkflowRun.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    mockRealtimeState.error = new Error("Old stream closed");
    const { rerender, result } = renderHook(
      ({ run }) =>
        useWorkflowRunStream({
          runId: run.id,
          run,
          workflow,
          ...callbacks,
        }),
      { initialProps: { run: oldRun } },
    );
    mockRealtimeState.error = null;
    rerender({ run: newRun });
    await act(async () => {
      rejectStart(new Error("Old dispatch failed"));
      finishLookup({ ok: true, value: { ...oldRun, status: "completed" } });
    });
    expect(result.current.streamError).toBeNull();
    expect(callbacks.setRun).not.toHaveBeenCalled();
  });

  it.each([
    [new Error("Dispatch unavailable"), "Dispatch unavailable"],
    ["non-error", "Failed to start workflow run"],
  ])(
    "reports a rejected run start and retries without duplicate dispatches (%s)",
    async (error, message) => {
      mockStartWorkflowRunAction
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ ok: true, value: { started: true } });
      const run = makeRun("pending");
      const callbacks = {
        setRun: vi.fn(),
        setNodeStates: vi.fn(),
        setSelectedNodeId: vi.fn(),
        loadAttachmentUrls: vi.fn(),
      };
      const { result } = renderHook(() =>
        useWorkflowRunStream({ runId: run.id, run, workflow, ...callbacks }),
      );
      act(() => result.current.retryStart());
      expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(result.current.streamError).toBe(message));
      await act(async () => result.current.retryStart());
      expect(mockStartWorkflowRunAction).toHaveBeenCalledTimes(2);
      expect(result.current.streamError).toBeNull();
    },
  );

  it("does not subscribe or retry when no run is selected", async () => {
    const { result } = renderHook(() =>
      useWorkflowRunStream({
        runId: "",
        run: null,
        workflow: null,
        setRun: vi.fn(),
        setNodeStates: vi.fn(),
        setSelectedNodeId: vi.fn(),
        loadAttachmentUrls: vi.fn(),
      }),
    );
    act(() => result.current.retryStart());
    const options = mockSubscribe.mock.lastCall?.[0];
    expect(options.enabled).toBe(false);
    await expect(options.token()).rejects.toThrow("No runId");
    expect(mockStartWorkflowRunAction).not.toHaveBeenCalled();
    expect(mockGetWorkflowRunRealtimeToken).not.toHaveBeenCalled();
  });

  it("polls the database while active without overlapping reconciliation", async () => {
    const run = makeRun("awaiting_tool_approval");
    const callbacks = {
      setRun: vi.fn(),
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    vi.useFakeTimers();
    try {
      mockRealtimeState.connectionStatus = "open";
      let finish!: (value: unknown) => void;
      mockGetWorkflowRun
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        )
        .mockResolvedValueOnce({
          ok: true,
          value: { ...run, status: "completed" },
        });
      const { unmount } = renderHook(() =>
        useWorkflowRunStream({ runId: run.id, run, workflow, ...callbacks }),
      );
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(mockGetWorkflowRun).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish({ ok: true, value: run });
      });
      expect(callbacks.setRun).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "awaiting_tool_approval" }),
      );
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(callbacks.setRun).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "completed" }),
      );
      expect(callbacks.loadAttachmentUrls).not.toHaveBeenCalled();
      unmount();
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(mockGetWorkflowRun).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles token failures and surfaces the stream error when the database cannot recover the run", async () => {
    mockRealtimeState.error = new Error("Stream disconnected");
    mockGetWorkflowRun.mockRejectedValueOnce(new Error("Database unavailable"));
    const run = makeRun("running");
    const callbacks = {
      setRun: vi.fn(),
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    const { result } = renderHook(() =>
      useWorkflowRunStream({ runId: "run-1", run, workflow, ...callbacks }),
    );
    await waitFor(() =>
      expect(result.current.streamError).toBe("Stream disconnected"),
    );
    expect(callbacks.setRun).not.toHaveBeenCalled();
    const options = mockSubscribe.mock.lastCall?.[0];
    mockGetWorkflowRunRealtimeToken
      .mockResolvedValueOnce({
        ok: false,
        error: { message: "Token unavailable" },
      })
      .mockResolvedValueOnce({ ok: true, value: "fixture-token" });
    await expect(options.token()).rejects.toThrow("Token unavailable");
    await expect(options.token()).resolves.toBe("fixture-token");
    expect(mockGetWorkflowRunRealtimeToken).toHaveBeenLastCalledWith("run-1");
  });

  it("uses the persisted failure reason when the stream drops", async () => {
    const run = makeRun("running");
    mockRealtimeState.error = "Stream disconnected";
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { ...run, status: "failed", errorMessage: "Persisted reason" },
    });
    const setRun = vi.fn();
    const callbacks = {
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    const { result } = renderHook(() =>
      useWorkflowRunStream({
        runId: run.id,
        run,
        workflow,
        setRun,
        ...callbacks,
      }),
    );
    await waitFor(() =>
      expect(result.current.streamError).toBe("Persisted reason"),
    );
    expect(setRun).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("does not replace a persisted failure without details with a transport error", async () => {
    const run = makeRun("awaiting_review");
    const callbacks = {
      setRun: vi.fn(),
      setNodeStates: vi.fn(),
      setSelectedNodeId: vi.fn(),
      loadAttachmentUrls: vi.fn(),
    };
    mockRealtimeState.error = new Error("Stream disconnected");
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true,
      value: { ...run, status: "failed" },
    });
    const { result } = renderHook(() =>
      useWorkflowRunStream({ runId: run.id, run, workflow, ...callbacks }),
    );
    await waitFor(() =>
      expect(callbacks.setRun).toHaveBeenCalledWith(
        expect.objectContaining({ status: "failed" }),
      ),
    );
    expect(result.current.streamError).toBeNull();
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
});
