import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useWorkflowEditor } from "@/components/workflows/editor/use-workflow-editor";
import * as graphPlanner from "@/lib/workflows/dag-planner";
import { hydrateWorkflowFormState } from "@/components/workflows/editor/workflow-editor-helpers";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowWithGraph,
} from "@/types/workflows/workflow";

const mockCreateWorkflow = vi.fn();
const mockUpdateWorkflow = vi.fn();
const mockGetWorkflow = vi.fn();
const mockDeleteWorkflow = vi.fn();
const mockRegenerate = vi.fn();
const mockSelectNode = vi.fn();
const mockUseUserModels = vi.fn(() => ({ models: [{ id: "gpt-4o" }], isLoading: false }));
vi.mock("@/actions/workflows/delete-workflow", () => ({
  deleteWorkflow: (...args: unknown[]) => mockDeleteWorkflow(...args),
}));
vi.mock("@/actions/workflows/regenerate-webhook-secret", () => ({
  regenerateWebhookSecret: (...args: unknown[]) => mockRegenerate(...args),
}));
vi.mock("@/actions/workflows/create-workflow", () => ({
  createWorkflow: (...args: unknown[]) => mockCreateWorkflow(...args),
}));
vi.mock("@/actions/workflows/update-workflow", () => ({
  updateWorkflow: (...args: unknown[]) => mockUpdateWorkflow(...args),
}));
vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: (...args: unknown[]) => mockGetWorkflow(...args),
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
  useUserModels: () => mockUseUserModels(),
}));

vi.mock("@/components/workflows/editor/use-workflow-runs", () => ({
  useWorkflowRuns: () => ({ runs: [], isLoadingRuns: false }),
}));

const mockUseWorkflowRunDialog = vi.fn();
const mockSetRunDialogOpen = vi.fn();
vi.mock("@/components/workflows/editor/use-workflow-run-dialog", () => ({
  useWorkflowRunDialog: (params: unknown) => {
    mockUseWorkflowRunDialog(params);
    return {
      runDialogOpen: false,
      setRunDialogOpen: mockSetRunDialogOpen,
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
  useWorkflowEditorStore: (select: (state: { setSelectedNodeId: typeof mockSelectNode }) => unknown) => select({ setSelectedNodeId: mockSelectNode }),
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
  access: undefined as WorkflowWithGraph["access"],
  setReasoningEffort: vi.fn(),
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
    mockFormState.requiresFileUpload = false;
    mockFormState.nodes = [makeTriggerNode()];
    mockFormState.setRequiresFileUpload = vi.fn((val: boolean) => {
      mockFormState.requiresFileUpload = val;
    });
    mockFormState.setNodes = vi.fn((nodes: WorkflowNode[]) => {
      mockFormState.nodes = nodes;
    });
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

  it("blocks opening run dialog when current draft has duplicate variable names or invalid graph", async () => {
    const { toast } = await import("sonner");
    mockSetRunDialogOpen.mockClear();
    vi.mocked(toast.error).mockClear();

    mockFormState.nodes = [
      {
        id: "n1",
        type: "manual_trigger",
        name: "Manual Trigger",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "dup" },
      },
      {
        id: "n2",
        type: "ai_step",
        name: "AI Step 1",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step",
          variableName: "dup",
          prompt: "",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
    ];

    const { result } = renderHook(() =>
      useWorkflowEditor({
        id: "wf-1",
        isNew: false,
        handleApiError: vi.fn(),
      }),
    );

    act(() => {
      result.current.setRunDialogOpen(true);
    });

    expect(mockSetRunDialogOpen).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      'Duplicate variable name "dup" across workflow nodes',
    );

    // Closing dialog is always allowed
    act(() => {
      result.current.setRunDialogOpen(false);
    });
    expect(mockSetRunDialogOpen).toHaveBeenCalledWith(false);
  });
});

describe("workflow editor commands", () => {
  const failure = { code: "NOT_FOUND", message: "Workflow missing" };
  const trigger = makeTriggerNode();
  const step: WorkflowNode = {
    id: "step-1", type: "ai_step", name: "Summarize", position: { x: 260, y: 180 },
    data: { kind: "ai_step", variableName: "summary", prompt: "Summarize", toolIds: [], mcpServerIds: [], requiresReview: false },
  };
  const edge: WorkflowEdge = { id: "edge-1", sourceNodeId: trigger.id, targetNodeId: step.id, sourceHandle: "main", targetHandle: "main" };

  function renderEditor(isNew = false) {
    const handleApiError = vi.fn();
    return {
      ...renderHook(() => useWorkflowEditor({ id: "wf-1", isNew, handleApiError })),
      handleApiError,
    };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    mockFormState.name = "Spreadsheets";
    mockFormState.nodes = [trigger];
    mockFormState.edges = [];
    mockFormState.access = undefined;
    mockFormState.setNodes = vi.fn();
    mockUseUserModels.mockReturnValue({ models: [{ id: "gpt-4o" }], isLoading: false });
  });

  it("opens a new node inspector but preserves a configured node unchanged", () => {
    const { result } = renderEditor();
    const position = { x: 30, y: 40 };
    act(() => result.current.handleAddNode("ai_step", position));
    const created = mockFormState.setNodes.mock.lastCall?.[0][1];
    expect(created).toMatchObject({ type: "ai_step", position, id: expect.any(String) });
    expect(mockSelectNode).toHaveBeenCalledExactlyOnceWith(created?.id);

    mockSelectNode.mockClear();
    act(() => result.current.handleAddNode("ai_step", position, step));
    expect(mockFormState.setNodes).toHaveBeenLastCalledWith([trigger, step]);
    expect(mockSelectNode).not.toHaveBeenCalled();
  });

  it("updates only the selected node and deletes its incoming and outgoing edges", () => {
    const unrelated: WorkflowNode = { ...step, id: "other" };
    const outgoing = { ...edge, id: "out", sourceNodeId: step.id, targetNodeId: unrelated.id };
    const untouched = { ...edge, id: "other-edge", sourceNodeId: trigger.id, targetNodeId: unrelated.id };
    mockFormState.nodes = [trigger, step, unrelated];
    mockFormState.edges = [edge, outgoing, untouched];
    const { result } = renderEditor();
    act(() => result.current.handleUpdateNode(step.id, { name: "Edited" }));
    expect(mockFormState.setNodes).toHaveBeenLastCalledWith([trigger, { ...step, name: "Edited" }, unrelated]);
    act(() => result.current.handleDeleteNode(step.id));
    expect(mockFormState.setNodes).toHaveBeenLastCalledWith([trigger, unrelated]);
    expect(mockFormState.setEdges).toHaveBeenCalledExactlyOnceWith([untouched]);
  });

  it("lays out overlapping graph nodes without changing their identity", () => {
    mockFormState.nodes = [trigger, { ...step, position: trigger.position }];
    mockFormState.edges = [edge];
    const { result } = renderEditor();
    act(() => result.current.handleAutoLayout());
    const nodes = mockFormState.setNodes.mock.lastCall?.[0] ?? [];
    expect(nodes.map(({ id }) => id)).toEqual([trigger.id, step.id]);
    expect(nodes[0].position).not.toEqual(nodes[1].position);
  });

  it("requires a saved workflow for secret rotation and preserves the old secret on failure", async () => {
    const draft = renderEditor(true);
    await act(async () => draft.result.current.handleRegenerateWebhookSecret());
    expect(mockRegenerate).not.toHaveBeenCalled();
    draft.unmount();

    const { result, handleApiError } = renderEditor();
    mockRegenerate.mockResolvedValueOnce({ ok: false, error: failure }).mockResolvedValueOnce({
      ok: true, value: { webhookSecret: "fixture-secret" },
    });
    await act(async () => result.current.handleRegenerateWebhookSecret());
    expect(handleApiError).toHaveBeenCalledWith(failure, "Failed to regenerate webhook secret");
    expect(mockFormState.setWebhookSecret).not.toHaveBeenCalled();

    await act(async () => result.current.handleRegenerateWebhookSecret());
    expect(mockRegenerate).toHaveBeenLastCalledWith("wf-1");
    expect(mockFormState.setWebhookSecret).toHaveBeenCalledExactlyOnceWith("fixture-secret");
  });

  it("blocks saves with a blank title or a missing variable and rejects cycles", async () => {
    mockFormState.name = "   ";
    const { result, rerender } = renderEditor();
    await act(async () => result.current.handleSave());
    expect(toast.error).toHaveBeenLastCalledWith("Please enter a workflow name");

    mockFormState.name = "Spreadsheets";
    mockFormState.nodes = [{ ...trigger, data: { ...trigger.data, variableName: " " } }];
    rerender();
    await act(async () => result.current.handleSave());
    expect(toast.error).toHaveBeenLastCalledWith('Node "Manual Trigger" is missing a variable name');

    mockFormState.nodes = [trigger, step];
    mockFormState.edges = [edge, { ...edge, id: "cycle", sourceNodeId: step.id, targetNodeId: trigger.id }];
    rerender();
    act(() => result.current.setRunDialogOpen(true));
    expect(mockSetRunDialogOpen).not.toHaveBeenCalled();
    expect(mockUpdateWorkflow).not.toHaveBeenCalled();

    mockFormState.edges = [edge];
    rerender();
    act(() => result.current.setRunDialogOpen(true));
    expect(mockSetRunDialogOpen).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("submits only editor-writable fields and refreshes the graph after builder chat save", async () => {
    mockFormState.access = { role: "editor", ownerId: "owner", ownerName: "Owner" };
    mockUpdateWorkflow.mockResolvedValueOnce({ ok: false, error: failure }).mockResolvedValueOnce({ ok: true, value: undefined });
    const remapped = { ...trigger, id: "persisted-trigger" };
    mockGetWorkflow.mockResolvedValueOnce({ ok: true, value: { nodes: [remapped], edges: [] } });
    const { result, handleApiError } = renderEditor();
    await act(async () => expect(await result.current.handleSaveForBuilderChat()).toBe(false));
    expect(handleApiError).toHaveBeenCalledWith(failure, "Failed to save workflow before chat");
    expect(mockGetWorkflow).not.toHaveBeenCalled();

    await act(async () => expect(await result.current.handleSaveForBuilderChat()).toBe(true));
    expect(mockUpdateWorkflow).toHaveBeenLastCalledWith("wf-1", expect.not.objectContaining({ modelId: expect.anything() }));
    expect(mockUpdateWorkflow).toHaveBeenLastCalledWith("wf-1", expect.objectContaining({ name: "Spreadsheets", nodes: [trigger], edges: [] }));
    expect(mockFormState.setNodes).toHaveBeenCalledWith([remapped]);
  });

  it.each([
    [true, "Failed to create workflow"],
    [false, "Failed to update workflow"],
  ])("surfaces server save failures and releases the save lock (new: %s)", async (isNew, message) => {
    const save = isNew ? mockCreateWorkflow : mockUpdateWorkflow;
    save.mockResolvedValueOnce({ ok: false, error: failure }).mockRejectedValueOnce(new Error("offline"));
    const { result, handleApiError } = renderEditor(isNew);
    await act(async () => result.current.handleSave());
    expect(handleApiError).toHaveBeenLastCalledWith(failure, message);
    await act(async () => result.current.handleSave());
    expect(handleApiError).toHaveBeenLastCalledWith(expect.any(Error), "Failed to save workflow");
    expect(result.current.isSaving).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("does not navigate away until the workflow delete succeeds", async () => {
    mockDeleteWorkflow.mockResolvedValueOnce({ ok: false, error: failure })
      .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true, value: undefined });
    const { result, handleApiError } = renderEditor();
    await act(async () => result.current.handleDelete());
    expect(handleApiError).toHaveBeenLastCalledWith(failure, "Failed to delete workflow");
    await act(async () => result.current.handleDelete());
    expect(handleApiError).toHaveBeenLastCalledWith(expect.any(Error), "Failed to delete workflow");
    expect(mockPush).not.toHaveBeenCalled();
    await act(async () => result.current.handleDelete());
    expect(mockPush).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Workflow deleted successfully");
    expect(result.current.isDeleting).toBe(false);
  });

  it("handles draft-only actions and creates a workflow without a builder redirect", async () => {
    const draft = renderEditor(true);
    mockUseUserModels.mockReturnValue({ models: [], isLoading: false });
    draft.rerender();
    expect(draft.result.current.hasNoModels).toBe(true);

    await act(async () => {
      expect(await draft.result.current.handleSaveForBuilderChat()).toBe(false);
      await draft.result.current.handleWorkflowMutated();
    });
    expect(mockGetWorkflow).not.toHaveBeenCalled();
    expect(mockUpdateWorkflow).not.toHaveBeenCalled();

    mockCreateWorkflow.mockResolvedValueOnce({ ok: true, value: { id: "created" } });
    await act(async () => draft.result.current.handleSave());
    expect(mockPush).toHaveBeenCalledExactlyOnceWith("/workflow-builder/created");
  });

  it("does not write an invalid builder graph and handles non-Error validation failures", async () => {
    const { result } = renderEditor();
    const validate = vi.spyOn(graphPlanner, "validateAndSortWorkflowGraph").mockImplementationOnce(() => {
      throw null;
    });
    try {
      await act(async () => expect(await result.current.handleSaveForBuilderChat()).toBe(false));
      expect(toast.error).toHaveBeenCalledWith("Workflow graph contains invalid connections or cycles");
      expect(mockUpdateWorkflow).not.toHaveBeenCalled();
    } finally {
      validate.mockRestore();
    }
  });

  it("keeps the current graph when remapped IDs cannot be reloaded after save", async () => {
    mockUpdateWorkflow.mockResolvedValueOnce({ ok: true, value: undefined });
    mockGetWorkflow.mockRejectedValueOnce(new Error("Refresh unavailable"));
    const { result, handleApiError } = renderEditor();
    await act(async () => result.current.handleSave());
    expect(mockFormState.setNodes).not.toHaveBeenCalled();
    expect(handleApiError).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Workflow updated successfully");
  });

  it("ignores failed refreshes and lays out only refreshed graphs with nearby nodes", async () => {
    const separated = { ...step, position: { x: trigger.position.x, y: trigger.position.y + 200 } };
    const overlapping = { ...step, position: trigger.position };
    const graph = { name: "Updated", nodes: [trigger, separated], edges: [edge] };
    mockGetWorkflow.mockResolvedValueOnce({ ok: false, error: failure })
      .mockResolvedValueOnce({ ok: true, value: graph })
      .mockResolvedValueOnce({ ok: true, value: { ...graph, nodes: [trigger, overlapping] } });
    const { result } = renderEditor();

    await act(async () => result.current.handleWorkflowMutated());
    expect(mockFormState.setNodes).not.toHaveBeenCalled();
    await act(async () => result.current.handleWorkflowMutated());
    expect(mockFormState.setNodes).toHaveBeenCalledExactlyOnceWith([trigger, separated]);

    mockFormState.setNodes.mockClear();
    await act(async () => result.current.handleWorkflowMutated());
    expect(mockFormState.setNodes).toHaveBeenNthCalledWith(1, [trigger, overlapping]);
    const layout = mockFormState.setNodes.mock.lastCall?.[0] ?? [];
    expect(layout.map(({ id }) => id)).toEqual([trigger.id, step.id]);
    expect(layout[0].position).not.toEqual(layout[1].position);
  });
});
