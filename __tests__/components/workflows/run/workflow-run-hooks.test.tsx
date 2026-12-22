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
}));
const mockHandleApiError = vi.hoisted(() => vi.fn());

vi.mock("inngest/react", () => ({
  useRealtime: () => mockRealtimeState,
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
});
