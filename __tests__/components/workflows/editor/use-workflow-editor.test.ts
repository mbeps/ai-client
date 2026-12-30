import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkflowEditor } from "@/components/workflows/editor/use-workflow-editor";
import { hydrateWorkflowFormState } from "@/components/workflows/editor/workflow-editor-helpers";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowNode,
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
  edges: [],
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
