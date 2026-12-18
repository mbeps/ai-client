import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { regenerateWebhookSecret } from "@/actions/workflows/regenerate-webhook-secret";
import { useWorkflowEditor } from "@/components/workflows/editor/use-workflow-editor";
import { ROUTES } from "@/config/routes";
import { hydrateWorkflowFormState } from "@/components/workflows/editor/workflow-editor-helpers";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowNode,
  type WorkflowEdge,
  type WorkflowWithGraph,
} from "@/types/workflows/workflow";

const mockCreateWorkflow = vi.fn();
const mockUpdateWorkflow = vi.fn();
const mockGetWorkflow = vi.fn();
vi.mock("@/actions/workflows/create-workflow", () => ({
  createWorkflow: (...args: unknown[]) => mockCreateWorkflow(...args),
}));
vi.mock("@/actions/workflows/update-workflow", () => ({
  updateWorkflow: (...args: unknown[]) => mockUpdateWorkflow(...args),
}));
vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: (...args: unknown[]) => mockGetWorkflow(...args),
}));
vi.mock("@/actions/workflows/delete-workflow", () => ({
  deleteWorkflow: vi.fn(),
}));
vi.mock("@/actions/workflows/regenerate-webhook-secret", () => ({
  regenerateWebhookSecret: vi.fn(),
}));

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: () => ({ models: [{ id: "gpt-4o" }], isLoading: false }),
}));

vi.mock("@/components/workflows/editor/use-workflow-runs", () => ({
  useWorkflowRuns: () => ({ runs: [], isLoadingRuns: false }),
}));

const mockUseWorkflowRunDialog = vi.fn();
vi.mock("@/components/workflows/editor/use-workflow-run-dialog", () => ({
  useWorkflowRunDialog: (params: unknown) => {
    mockUseWorkflowRunDialog(params);
    return {
      runDialogOpen: false,
      setRunDialogOpen: vi.fn(),
      runFiles: [],
      setRunFiles: vi.fn(),
      initialInputJson: "",
      setInitialInputJson: vi.fn(),
      dryRun: false,
      setDryRun: vi.fn(),
      isStartingRun: false,
      handleStartRun: vi.fn(),
    };
  },
}));

vi.mock("@/lib/store/use-workflow-editor-store", () => ({
  useWorkflowEditorStore: () => ({ setSelectedNodeId: vi.fn() }),
}));

const mockFormState = {
  name: "Spreadsheets",
  setName: vi.fn(),
  description: "",
  setDescription: vi.fn(),
  globalContext: "",
  setGlobalContext: vi.fn(),
  modelId: "gpt-4o",
  setModelId: vi.fn(),
  tools: new Set<string>(),
  setTools: vi.fn(),
  skillMode: "dynamic" as const,
  setSkillMode: vi.fn(),
  skillIds: new Set<string>(),
  setSkillIds: vi.fn(),
  knowledgeBaseIds: new Set<string>(),
  setKnowledgeBaseIds: vi.fn(),
  subagentIds: [] as string[],
  setSubagentIds: vi.fn(),
  requiresFileUpload: false,
  setRequiresFileUpload: vi.fn(),
  canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
  setCanvasConfig: vi.fn(),
  approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  setApprovalConfig: vi.fn(),
  webhookSecret: null as string | null,
  setWebhookSecret: vi.fn(),
  nodes: [] as WorkflowNode[],
  setNodes: vi.fn(),
  edges: [] as WorkflowEdge[],
  setEdges: vi.fn(),
  mcpServers: [],
  knowledgebases: [],
  skills: [],
  agents: [],
  isLoading: false,
  handleToggleTool: vi.fn(),
  handleBulkSelectTools: vi.fn(),
  handleToggleSubagent: vi.fn(),
};

vi.mock("@/components/workflows/editor/use-workflow-editor-form", () => ({
  useWorkflowEditorForm: () => mockFormState,
}));

function makeTriggerNode(): WorkflowNode {
  return {
    id: "trigger-1",
    type: "manual_trigger",
    name: "Manual Trigger",
    position: { x: 80, y: 180 },
    data: {
      kind: "manual_trigger",
      variableName: "trigger",
    },
  };
}

describe("workflow requiresFileUpload single source of truth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFormState.name = "Spreadsheets";
    mockFormState.edges = [];
    mockFormState.requiresFileUpload = false;
    mockFormState.nodes = [makeTriggerNode()];
    mockFormState.setRequiresFileUpload = vi.fn((val: boolean) => {
      mockFormState.requiresFileUpload = val;
    });
    mockFormState.setNodes = vi.fn((nodes: WorkflowNode[]) => {
      mockFormState.nodes = nodes;
    });
  });

  it("updates and lays out nodes while removing edges incident to a deleted node", () => {
    mockFormState.edges = [
      {
        id: "out",
        sourceNodeId: "trigger-1",
        targetNodeId: "step",
        sourceHandle: "main",
        targetHandle: "main",
      },
      {
        id: "in",
        sourceNodeId: "step",
        targetNodeId: "trigger-1",
        sourceHandle: "main",
        targetHandle: "main",
      },
      {
        id: "retained",
        sourceNodeId: "step",
        targetNodeId: "next",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ];
    const { result } = renderHook(() =>
      useWorkflowEditor({ id: "wf-1", isNew: false, handleApiError: vi.fn() }),
    );
    act(() => result.current.handleAddNode("ai_step", { x: 0, y: 0 }));
    act(() =>
      result.current.handleAddNode(
        "manual_trigger",
        { x: 0, y: 0 },
        { ...makeTriggerNode(), id: "next" },
      ),
    );
    act(() =>
      result.current.handleUpdateNode("trigger-1", { name: "Renamed" }),
    );
    expect(mockFormState.nodes[0].name).toBe("Renamed");
    expect(mockFormState.nodes).toHaveLength(3);
    act(() => result.current.handleAutoLayout());
    expect(mockFormState.nodes[0].position).not.toEqual({ x: 80, y: 180 });
    act(() => result.current.handleDeleteNode("trigger-1"));
    expect(mockFormState.nodes.some((node) => node.id === "trigger-1")).toBe(
      false,
    );
    expect(mockFormState.setEdges).toHaveBeenLastCalledWith([
      mockFormState.edges[2],
    ]);
  });

  it("does not save a blank name or invalid graph", async () => {
    const { result } = renderHook(() =>
      useWorkflowEditor({ id: "wf-1", isNew: false, handleApiError: vi.fn() }),
    );
    mockFormState.name = " ";
    await act(() => result.current.handleSave());
    expect(toast.error).toHaveBeenCalledWith("Please enter a workflow name");
    mockFormState.name = "Workflow";
    mockFormState.edges = [
      {
        id: "cycle",
        sourceNodeId: "trigger-1",
        targetNodeId: "trigger-1",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ];
    await act(() => result.current.handleSave());
    expect(toast.error).toHaveBeenLastCalledWith("Workflow contains a cycle");
    expect(mockUpdateWorkflow).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "reports failed saves and clears pending state (new=%s)",
    async (isNew) => {
      const handleApiError = vi.fn();
      const error = { code: "INTERNAL", message: "Save unavailable" };
      const action = isNew ? mockCreateWorkflow : mockUpdateWorkflow;
      action
        .mockResolvedValueOnce({ ok: false, error })
        .mockRejectedValueOnce(new Error("Offline"));
      const { result } = renderHook(() =>
        useWorkflowEditor({ id: "wf-1", isNew, handleApiError }),
      );
      await act(() => result.current.handleSave());
      expect(handleApiError).toHaveBeenCalledWith(
        error,
        isNew ? "Failed to create workflow" : "Failed to update workflow",
      );
      await act(() => result.current.handleSave());
      expect(handleApiError).toHaveBeenLastCalledWith(
        new Error("Offline"),
        "Failed to save workflow",
      );
      expect(result.current.isSaving).toBe(false);
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it("creates a workflow and redirects to its editor when no chat panel was requested", async () => {
    mockCreateWorkflow.mockResolvedValueOnce({
      ok: true,
      value: { id: "new-workflow" },
    });
    const { result } = renderHook(() =>
      useWorkflowEditor({ id: "new", isNew: true, handleApiError: vi.fn() }),
    );
    await act(() => result.current.handleSave());
    expect(mockPush).toHaveBeenCalledWith(
      ROUTES.WORKFLOWS.AUTOMATIONS.detail("new-workflow"),
    );
  });

  it("reflows overlapping nodes after builder edits, but not on a new workflow or failed fetch", async () => {
    const { result, rerender } = renderHook(
      ({ isNew }) =>
        useWorkflowEditor({ id: "wf-1", isNew, handleApiError: vi.fn() }),
      {
        initialProps: { isNew: true },
      },
    );
    await act(() => result.current.handleWorkflowMutated());
    expect(mockGetWorkflow).not.toHaveBeenCalled();
    rerender({ isNew: false });
    const nodes = [makeTriggerNode(), { ...makeTriggerNode(), id: "next" }];
    mockGetWorkflow.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({
      ok: true,
      value: { id: "wf-1", name: "Edited", nodes, edges: [] },
    });
    await act(() => result.current.handleWorkflowMutated());
    expect(mockFormState.setNodes).not.toHaveBeenCalled();
    await act(() => result.current.handleWorkflowMutated());
    expect(mockFormState.setNodes).toHaveBeenNthCalledWith(1, nodes);
    expect(mockFormState.nodes[0].position).not.toEqual(
      mockFormState.nodes[1].position,
    );
  });

  it("only opens builder chat after saving an existing valid workflow", async () => {
    const handleApiError = vi.fn();
    const { result, rerender } = renderHook(
      ({ isNew }) => useWorkflowEditor({ id: "wf-1", isNew, handleApiError }),
      {
        initialProps: { isNew: true },
      },
    );
    expect(await result.current.handleSaveForBuilderChat()).toBe(false);
    expect(mockUpdateWorkflow).not.toHaveBeenCalled();
    rerender({ isNew: false });
    mockFormState.name = "";
    expect(await result.current.handleSaveForBuilderChat()).toBe(false);
    mockFormState.name = "Workflow";
    const error = { code: "INTERNAL", message: "Save unavailable" };
    mockUpdateWorkflow
      .mockResolvedValueOnce({ ok: false, error })
      .mockResolvedValueOnce({ ok: true, value: { id: "wf-1" } });
    expect(await result.current.handleSaveForBuilderChat()).toBe(false);
    expect(handleApiError).toHaveBeenCalledWith(
      error,
      "Failed to save workflow before chat",
    );
    mockGetWorkflow.mockRejectedValueOnce(new Error("Refresh failed"));
    expect(await result.current.handleSaveForBuilderChat()).toBe(true);
    expect(mockFormState.setNodes).not.toHaveBeenCalled();
  });

  it("regenerates existing webhook secrets and reports a failed regeneration", async () => {
    const handleApiError = vi.fn();
    const { result, rerender } = renderHook(
      ({ isNew }) => useWorkflowEditor({ id: "wf-1", isNew, handleApiError }),
      {
        initialProps: { isNew: true },
      },
    );
    await result.current.handleRegenerateWebhookSecret();
    expect(regenerateWebhookSecret).not.toHaveBeenCalled();
    rerender({ isNew: false });
    const error = { code: "INTERNAL", message: "Rotation failed" } as const;
    vi.mocked(regenerateWebhookSecret)
      .mockResolvedValueOnce({ ok: false, error })
      .mockResolvedValueOnce({
        ok: true,
        value: { webhookSecret: "replacement" },
      });
    await result.current.handleRegenerateWebhookSecret();
    expect(handleApiError).toHaveBeenCalledWith(
      error,
      "Failed to regenerate webhook secret",
    );
    await result.current.handleRegenerateWebhookSecret();
    expect(mockFormState.setWebhookSecret).toHaveBeenCalledWith("replacement");
  });

  it("resets the deletion state after returned failures, rejections, and success", async () => {
    const handleApiError = vi.fn();
    const error = { code: "INTERNAL", message: "Delete failed" } as const;
    vi.mocked(deleteWorkflow)
      .mockResolvedValueOnce({ ok: false, error })
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ ok: true, value: undefined });
    const { result } = renderHook(() =>
      useWorkflowEditor({ id: "wf-1", isNew: false, handleApiError }),
    );
    await act(() => result.current.handleDelete());
    expect(handleApiError).toHaveBeenCalledWith(
      error,
      "Failed to delete workflow",
    );
    await act(() => result.current.handleDelete());
    expect(handleApiError).toHaveBeenLastCalledWith(
      new Error("Offline"),
      "Failed to delete workflow",
    );
    expect(mockPush).not.toHaveBeenCalled();
    await act(() => result.current.handleDelete());
    expect(mockPush).toHaveBeenCalledWith(ROUTES.WORKFLOWS.AUTOMATIONS.path);
    expect(result.current.isDeleting).toBe(false);
  });

  it("hydrates requiresFileUpload strictly from workflow.requiresFileUpload without mutating nodes", () => {
    const setters = {
      setName: vi.fn(),
      setDescription: vi.fn(),
      setGlobalContext: vi.fn(),
      setModelId: vi.fn(),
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

    const workflow = {
      id: "wf-1",
      name: "Spreadsheets",
      description: null,
      globalContext: null,
      modelId: null,
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      knowledgeBaseIds: [],
      subagentIds: [],
      requiresFileUpload: true,
      canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
      approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
      webhookSecret: null,
      nodes: [makeTriggerNode()],
      edges: [],
    } as unknown as WorkflowWithGraph;

    hydrateWorkflowFormState(workflow, setters);

    expect(setters.setRequiresFileUpload).toHaveBeenCalledWith(true);
    expect(setters.setNodes).toHaveBeenCalledWith([makeTriggerNode()]);
  });

  it("toggles requiresFileUpload via form state without writing JSONB keys to manual_trigger node", () => {
    const { result } = renderHook(() =>
      useWorkflowEditor({
        id: "wf-1",
        isNew: false,
        handleApiError: vi.fn(),
      }),
    );

    act(() => {
      result.current.setRequiresFileUpload(true);
    });

    expect(mockFormState.setRequiresFileUpload).toHaveBeenCalledWith(true);
    expect(mockFormState.setNodes).not.toHaveBeenCalled();
  });

  it("blocks repeated handleCreateDraftForBuilderChat calls while handleSave is pending", async () => {
    let resolveCreate!: (val: unknown) => void;
    mockCreateWorkflow.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { result } = renderHook(() =>
      useWorkflowEditor({
        id: "new",
        isNew: true,
        handleApiError: vi.fn(),
      }),
    );

    let firstPromise!: Promise<void>;
    let secondPromise!: Promise<void>;
    act(() => {
      firstPromise = result.current.handleCreateDraftForBuilderChat();
      secondPromise = result.current.handleCreateDraftForBuilderChat();
    });

    expect(mockCreateWorkflow).toHaveBeenCalledTimes(1);
    expect(result.current.isSaving).toBe(true);

    await act(async () => {
      resolveCreate({ ok: true, value: { id: "wf-new-1" } });
      await Promise.all([firstPromise, secondPromise]);
    });

    expect(result.current.isSaving).toBe(false);
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining("wf-new-1?panel=chat"),
    );
  });

  it("ignores stale out-of-order and post-unmount getWorkflow responses in handleWorkflowMutated", async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;
    mockGetWorkflow
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result, unmount } = renderHook(() =>
      useWorkflowEditor({
        id: "wf-1",
        isNew: false,
        handleApiError: vi.fn(),
      }),
    );

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.handleWorkflowMutated();
      p2 = result.current.handleWorkflowMutated();
    });

    await act(async () => {
      resolveSecond({
        ok: true,
        value: {
          id: "wf-1",
          name: "Latest Name",
          description: "",
          globalContext: "",
          modelId: "gpt-4o",
          reasoningEffort: "medium",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          knowledgeBaseIds: [],
          subagentIds: [],
          requiresFileUpload: false,
          canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
          approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
          webhookSecret: null,
          nodes: [],
          edges: [],
        },
      });
      await p2;
    });
    expect(mockFormState.setName).toHaveBeenCalledWith("Latest Name");

    mockFormState.setName.mockClear();
    await act(async () => {
      resolveFirst({
        ok: true,
        value: {
          id: "wf-1",
          name: "Stale Name",
          description: "",
          globalContext: "",
          modelId: "gpt-4o",
          reasoningEffort: "medium",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          knowledgeBaseIds: [],
          subagentIds: [],
          requiresFileUpload: false,
          canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
          approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
          webhookSecret: null,
          nodes: [],
          edges: [],
        },
      });
      await p1;
    });
    expect(mockFormState.setName).not.toHaveBeenCalled();

    let resolveThird!: (val: unknown) => void;
    mockGetWorkflow.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveThird = resolve;
        }),
    );
    let p3!: Promise<void>;
    act(() => {
      p3 = result.current.handleWorkflowMutated();
    });
    unmount();
    await act(async () => {
      resolveThird({
        ok: true,
        value: {
          id: "wf-1",
          name: "After Unmount",
          description: "",
          globalContext: "",
          modelId: "gpt-4o",
          reasoningEffort: "medium",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          knowledgeBaseIds: [],
          subagentIds: [],
          requiresFileUpload: false,
          canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
          approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
          webhookSecret: null,
          nodes: [],
          edges: [],
        },
      });
      await p3;
    });
    expect(mockFormState.setName).not.toHaveBeenCalled();
  });

  it("syncs server-remapped nodes and edges via getWorkflow after updateWorkflow succeeds", async () => {
    const remappedNodes = [
      {
        id: "remapped-node-1",
        type: "manual_trigger" as const,
        name: "Manual Trigger",
        position: { x: 80, y: 180 },
        data: { kind: "manual_trigger" as const, variableName: "trigger" },
      },
    ];
    const remappedEdges = [
      {
        id: "remapped-edge-1",
        sourceNodeId: "remapped-node-1",
        targetNodeId: "remapped-node-1",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ];
    mockUpdateWorkflow.mockResolvedValue({ ok: true, value: { id: "wf-1" } });
    mockGetWorkflow.mockResolvedValue({
      ok: true,
      value: {
        id: "wf-1",
        name: "Spreadsheets",
        nodes: remappedNodes,
        edges: remappedEdges,
      },
    });

    const { result } = renderHook(() =>
      useWorkflowEditor({
        id: "wf-1",
        isNew: false,
        handleApiError: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleSave();
    });

    expect(mockUpdateWorkflow).toHaveBeenCalledTimes(1);
    expect(mockGetWorkflow).toHaveBeenCalledWith("wf-1");
    expect(mockFormState.setNodes).toHaveBeenCalledWith(remappedNodes);
    expect(mockFormState.setEdges).toHaveBeenCalledWith(remappedEdges);
  });
});
