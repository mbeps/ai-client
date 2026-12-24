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
  lastOptions: null as null | { token?: () => Promise<unknown>; channel?: unknown },
}));
const mockHandleApiError = vi.hoisted(() => vi.fn());

vi.mock("inngest/react", () => ({
  useRealtime: (opts: { token?: () => Promise<unknown>; channel?: unknown }) => {
    mockSubscribe(opts);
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

describe("Workflow run resource loading", () => {
  const firstNode: WorkflowNode = {
    id: "trigger",
    name: "Trigger",
    type: "manual_trigger",
    position: { x: 0, y: 0 },
    data: { kind: "manual_trigger", variableName: "input" },
  };
  const secondNode: WorkflowNode = {
    id: "step",
    name: "Review",
    type: "ai_step",
    position: { x: 100, y: 0 },
    data: {
      kind: "ai_step", variableName: "step", prompt: "Review", requiresReview: true,
      toolIds: [], mcpServerIds: [],
    },
  };
  const artifact = { id: "report", title: "Report", type: "markdown", content: "Ready" } as const;
  const graph = { ...workflow, nodes: [firstNode, secondNode] };

  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["completed", "step"],
    ["running", "trigger"],
  ] as const)("selects an appropriate node on opening a %s run", async (status, expectedNode) => {
    mockGetWorkflowRun.mockResolvedValueOnce({ ok: true, value: {
      ...makeRun(status),
      nodeStates: { step: { status: "completed", artifact }, trigger: { status: "completed" } },
      inputAttachmentIds: ["input", "expired"],
      outputAttachmentIds: ["report"],
    } });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: {
      ...graph, nodes: [...graph.nodes, { ...secondNode, id: "unfinished" }],
    } });
    mockGetAttachmentUrl
      .mockResolvedValueOnce({ ok: true, value: { url: "https://files.example.com/input", name: "input.txt" } })
      .mockResolvedValueOnce({ ok: false, error: { code: ERROR_CODE.NOT_FOUND, message: "Expired" } })
      .mockRejectedValueOnce(new Error("Unavailable"));
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.attachmentMeta).toEqual({
      input: { url: "https://files.example.com/input", name: "input.txt" },
    }));
    expect(result.current.selectedNodeId).toBe(expectedNode);
    expect(result.current.loadError).toBeNull();
  });

  it.each([
    [false, { code: ERROR_CODE.NOT_FOUND, message: "Missing" }, null],
    [false, { code: ERROR_CODE.INTERNAL, message: "" }, "Failed to load workflow run"],
    [true, null, null],
  ] as const)("handles a run lookup without a row (%s, %j)", async (ok, error, expected) => {
    mockGetWorkflowRun.mockResolvedValueOnce(ok ? { ok, value: null } : { ok, error });
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.run).toBeNull();
    expect(result.current.loadError).toBe(expected);
    expect(mockGetWorkflow).not.toHaveBeenCalled();
    await act(() => result.current.handleSubmitReview(true));
    expect(mockApproveWorkflowRunAction).not.toHaveBeenCalled();
  });

  it.each([
    [{ ok: false, error: { code: ERROR_CODE.NOT_FOUND, message: "Deleted" } }, null],
    [{ ok: false, error: { code: ERROR_CODE.INTERNAL, message: "" } }, "Failed to load workflow"],
    [{ ok: false, error: { code: ERROR_CODE.INTERNAL, message: "Graph unavailable" } }, "Graph unavailable"],
    [{ ok: true, value: null }, null],
  ])("handles a workflow lookup without a graph (%j)", async (response, error) => {
    mockGetWorkflowRun.mockResolvedValueOnce({ ok: true, value: makeRun("completed") });
    mockGetWorkflow.mockResolvedValueOnce(response);
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.workflow).toBeNull();
    expect(result.current.loadError).toBe(error);
    expect(result.current.selectedNodeId).toBeNull();
    if (!error) expect(result.current.run?.status).toBe("completed");
  });

  it.each([
    [new Error("Network disconnected"), "Network disconnected"],
    ["request rejected", "Failed to load workflow run"],
  ])("reports a rejected load (%s)", async (reason, message) => {
    mockGetWorkflowRun.mockRejectedValueOnce(reason);
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBe(message);
  });

  it.each([true, false])("submits each tool decision and resolves the active approval gate (approved=%s)", async (approved) => {
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true, value: { ...makeRun("awaiting_tool_approval"), currentNodeId: "step" },
    });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: graph });
    mockApproveWorkflowRunAction.mockResolvedValueOnce({ ok: true, value: undefined });
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.selectedNodeId).toBe("step"));
    await act(() => result.current.handleSubmitToolDecisions(approved, { call1: true, call2: false }));
    expect(mockApproveWorkflowRunAction).toHaveBeenCalledWith({
      runId: "run-1",
      nodeId: "step",
      approved,
      feedback: undefined,
      toolDecisions: [
        { approvalId: "call1", approved: true },
        { approvalId: "call2", approved: false },
      ],
    });
    expect(result.current.run?.status).toBe(approved ? "running" : "failed");
    expect(result.current.isApproving).toBe(false);
  });

  it.each(["Approval failed", ""])("leaves a rejected approval request at the gate (%j)", async (message) => {
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true, value: { ...makeRun("awaiting_review"), currentNodeId: "step" },
    });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: graph });
    mockApproveWorkflowRunAction.mockResolvedValueOnce({
      ok: false, error: { code: ERROR_CODE.INTERNAL, message },
    });
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.selectedNodeId).toBe("step"));
    await act(() => result.current.handleSubmitReview(true, ""));
    expect(result.current.run?.status).toBe("awaiting_review");
    expect(result.current.isApproving).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith(message || "Failed to submit approval");
  });

  it("does not overwrite a new run while an old graph request is pending", async () => {
    const oldGraph = Promise.withResolvers<unknown>();
    mockGetWorkflowRun
      .mockResolvedValueOnce({ ok: true, value: makeRun("running") })
      .mockResolvedValueOnce({ ok: true, value: { ...makeRun("completed"), id: "run-2" } });
    mockGetWorkflow.mockReturnValueOnce(oldGraph.promise).mockResolvedValueOnce({ ok: true, value: graph });
    const { result, rerender } = renderHook(({ id }) => useWorkflowRunData(id), {
      initialProps: { id: "run-1" },
    });
    await waitFor(() => expect(mockGetWorkflow).toHaveBeenCalledOnce());
    rerender({ id: "run-2" });
    await waitFor(() => expect(result.current.run?.id).toBe("run-2"));
    await act(async () => oldGraph.resolve({ ok: true, value: workflow }));
    expect(result.current.workflow).toBe(graph);
  });

  it("does not bind an old graph or attachments after disposal", async () => {
    const urls = Promise.withResolvers<unknown>();
    mockGetWorkflowRun.mockResolvedValueOnce({ ok: true, value: makeRun("pending") });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: graph });
    mockGetAttachmentUrl.mockReturnValueOnce(urls.promise);
    const { result, unmount } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.workflow).toBe(graph));
    let loading!: Promise<void>;
    act(() => { loading = result.current.loadAttachmentUrls(["input"]); });
    unmount();
    await act(async () => {
      urls.resolve({ ok: true, value: { url: "https://files.example.com/input", name: "input.txt" } });
      await loading;
    });
    expect(result.current.attachmentMeta).toEqual({});
  });

  it("falls back to an input artifact when the selected node has no output", async () => {
    mockGetAttachmentArtifact.mockResolvedValueOnce({ ok: true, value: artifact });
    const { result } = renderHook(() => useWorkflowRunArtifacts({
      nodeStates: {}, selectedNodeId: null, inputAttachmentIds: ["input"],
    }));
    await waitFor(() => expect(result.current.currentArtifact).toMatchObject({
      id: "att-report", messageId: "node-input", title: "Output - Report",
    }));
    expect(result.current.hasAnyArtifact).toBe(true);
  });

  it.each([
    undefined,
    new Error("Artifact unavailable"),
    "Network failure",
  ])("stops loading when the attachment cannot be previewed (%s)", async (reason) => {
    if (reason === undefined) {
      mockGetAttachmentArtifact.mockResolvedValueOnce({ ok: false, error: { code: ERROR_CODE.NOT_FOUND } });
    } else {
      mockGetAttachmentArtifact.mockRejectedValueOnce(reason);
    }
    const { result } = renderHook(() => useWorkflowRunArtifacts({
      nodeStates: {}, selectedNodeId: null, inputAttachmentIds: ["input"],
    }));
    await waitFor(() => expect(result.current.isLoadingArtifact).toBe(false));
    expect(result.current.currentArtifact).toBeNull();
    expect(result.current.hasAnyArtifact).toBe(true);
  });

  it("does not associate an off-screen attachment response with a newer selection", async () => {
    const stale = Promise.withResolvers<unknown>();
    mockGetAttachmentArtifact.mockReturnValueOnce(stale.promise);
    const states: Record<string, WorkflowNodeRunState> = {
      trigger: { status: "completed", outputAttachmentId: "old-file" },
      step: { status: "completed", artifact },
    };
    const { result, rerender } = renderHook(({ selectedNodeId }) => useWorkflowRunArtifacts({
      selectedNodeId, nodeStates: states, nodes: graph.nodes,
    }), { initialProps: { selectedNodeId: "trigger" } });
    expect(result.current.isLoadingArtifact).toBe(true);
    rerender({ selectedNodeId: "step" });
    await act(async () => stale.resolve({ ok: true, value: { ...artifact, id: "old" } }));
    expect(result.current.currentArtifact?.id).toBe("report");
    expect(result.current.isLoadingArtifact).toBe(false);
  });
});

describe("Run cancellation boundaries", () => {
  it("has no preview without a node artifact, loaded output or attached input", () => {
    const { result } = renderHook(() => useWorkflowRunArtifacts({ selectedNodeId: null, nodeStates: {} }));
    expect(result.current).toEqual({ isLoadingArtifact: false, currentArtifact: null, hasAnyArtifact: false });
  });

  it("does not apply approvals after the active run has been cleared", async () => {
    const approval = Promise.withResolvers<unknown>();
    mockGetWorkflowRun.mockResolvedValueOnce({
      ok: true, value: { ...makeRun("awaiting_review"), currentNodeId: "step" },
    });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: workflow });
    mockApproveWorkflowRunAction.mockReturnValueOnce(approval.promise);
    const { result } = renderHook(() => useWorkflowRunData("run-1"));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let submitted!: Promise<void>;
    act(() => { submitted = result.current.handleSubmitReview(true); });
    act(() => result.current.setRun(null));
    await act(async () => {
      approval.resolve({ ok: true, value: undefined });
      await submitted;
    });
    expect(result.current.run).toBeNull();
    expect(result.current.isApproving).toBe(false);
  });

  it("does not report a transport failure for a run the viewer has left", async () => {
    const old = Promise.withResolvers<unknown>();
    mockGetWorkflowRun.mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ ok: true, value: { ...makeRun("completed"), id: "run-2" } });
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: workflow });
    const { result, rerender } = renderHook(({ id }) => useWorkflowRunData(id), { initialProps: { id: "run-1" } });
    rerender({ id: "run-2" });
    await waitFor(() => expect(result.current.run?.id).toBe("run-2"));
    await act(async () => old.reject(new Error("Stale network failure")));
    expect(result.current.loadError).toBeNull();
    expect(result.current.run?.id).toBe("run-2");
  });

  it("does not attempt database reconciliation for a stream without a run ID", async () => {
    mockGetWorkflowRun.mockClear();
    mockRealtimeState.error = new Error("Unable to subscribe");
    try {
      const { result } = renderHook(() => useWorkflowRunStream({
        runId: "", run: { ...makeRun("running"), id: "" }, workflow,
        setRun: vi.fn(), setNodeStates: vi.fn(), setSelectedNodeId: vi.fn(), loadAttachmentUrls: vi.fn(),
      }));
      await waitFor(() => expect(result.current.streamError).toBe("Unable to subscribe"));
      expect(mockGetWorkflowRun).not.toHaveBeenCalled();
    } finally {
      mockRealtimeState.error = null;
    }
  });
});
