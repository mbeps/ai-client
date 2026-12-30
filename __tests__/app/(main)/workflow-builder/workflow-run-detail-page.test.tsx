import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import { notFound } from "next/navigation";
import WorkflowRunDetailPage from "@/app/(main)/workflow-builder/[id]/[runId]/page";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
} from "@/types/workflows/workflow";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "wf-1", runId: "run-1" }),
  notFound: vi.fn(),
}));

vi.mock("@/components/workflows/canvas/workflow-canvas", () => ({
  WorkflowCanvas: ({
    selectedNodeId,
    onSelectNode,
  }: {
    selectedNodeId?: string | null;
    onSelectNode?: (id: string | null) => void;
  }) => (
    <div>
      <button
        type="button"
        data-testid="mock-readonly-canvas"
        data-selected={selectedNodeId ?? ""}
        onClick={() => onSelectNode?.("n1")}
      >
        Live Graph
      </button>
      <button
        type="button"
        data-testid="mock-canvas-pane-clear"
        onClick={() => onSelectNode?.(null)}
      >
        Clear Selection
      </button>
    </div>
  ),
}));

vi.mock("@/components/chat/artifact-panel", () => ({
  ArtifactPanel: ({ artifact, onClose }: { artifact: { title: string }; onClose: () => void }) => (
    <div data-testid="mock-run-artifact">{artifact.title}<button onClick={onClose}>Close preview</button></div>
  ),
}));

const mockSetSelectedNodeId = vi.fn();
const mockRetryLoad = vi.fn();
const mockRetryStart = vi.fn();

const mockUseWorkflowRunData = vi.hoisted(() => vi.fn());
const mockUseWorkflowRunStream = vi.hoisted(() => vi.fn());

vi.mock("@/components/workflows/run/use-workflow-run-data", () => ({
  useWorkflowRunData: mockUseWorkflowRunData,
}));

vi.mock("@/components/workflows/run/use-workflow-run-stream", () => ({
  useWorkflowRunStream: mockUseWorkflowRunStream,
}));

vi.mock("@/components/workflows/run/use-workflow-run-artifacts", () => ({
  useWorkflowRunArtifacts: () => ({
    isLoadingArtifact: false,
    currentArtifact: {
      id: "art-1",
      type: "markdown",
      title: "Generated Spec",
      content: "# Spec",
    },
    hasAnyArtifact: true,
  }),
}));

describe("WorkflowRunDetailPage", () => {
  let mediaListeners: Array<(e: MediaQueryListEvent) => void> = [];
  let isDesktopMatch = true;

  beforeEach(() => {
    mediaListeners = [];
    isDesktopMatch = true;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: isDesktopMatch,
        media: query,
        onchange: null,
        addEventListener: (_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners.push(listener);
        },
        removeEventListener: (_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners = mediaListeners.filter((l) => l !== listener);
        },
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  function baseRunData(overrides: Record<string, unknown> = {}) {
    return {
      run: {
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
      setRun: vi.fn(),
      workflow: {
        id: "wf-1",
        userId: "u-1",
        name: "Live DAG Workflow",
        description: "",
        tools: [],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: [],
        subagentIds: [],
        requiresFileUpload: false,
        canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
        approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
        nodes: [
          {
            id: "n1",
            type: "ai_step",
            name: "Review Step",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: true,
            },
          },
        ],
        edges: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      nodeStates: {
        n1: { status: "awaiting_review", reviewPhase: "after" },
      },
      setNodeStates: vi.fn(),
      selectedNodeId: "n1",
      setSelectedNodeId: mockSetSelectedNodeId,
      isArtifactOpen: true,
      setIsArtifactOpen: vi.fn(),
      isLoading: false,
      loadError: null,
      retryLoad: mockRetryLoad,
      isApproving: false,
      attachmentMeta: {},
      loadAttachmentUrls: vi.fn(),
      handleSubmitReview: vi.fn(),
      handleSubmitToolDecisions: vi.fn(),
      ...overrides,
    };
  }

  it("renders approval banner, live graph view, timeline toggle, and preview pane", () => {
    mockUseWorkflowRunData.mockReturnValue(baseRunData());
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: null,
      retryStart: mockRetryStart,
    });

    render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    expect(screen.getByText("Live DAG Workflow")).toBeInTheDocument();
    const canvas = screen.getByTestId("mock-readonly-canvas");
    expect(canvas).toHaveAttribute("data-selected", "n1");
    fireEvent.click(canvas);
    expect(mockSetSelectedNodeId).toHaveBeenCalledWith("n1");
    expect(screen.getAllByTestId("mock-run-artifact")[0]).toHaveTextContent(
      "Generated Spec",
    );
    expect(
      screen.getByRole("button", { name: /Approve & Continue/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Timeline View/i }));
    expect(screen.getByText("Review Step")).toBeInTheDocument();
  });

  it("closes preview once (no dual-mount) and handles a run with no current node", () => {
    const data = baseRunData();
    data.run.currentNodeId = null as unknown as string;
    const setIsArtifactOpen = vi.fn();
    mockUseWorkflowRunData.mockReturnValue({ ...data, setIsArtifactOpen });
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });
    render(<TooltipProvider><WorkflowRunDetailPage /></TooltipProvider>);

    const closeButtons = screen.getAllByRole("button", { name: "Close preview" });
    expect(closeButtons).toHaveLength(1);
    fireEvent.click(closeButtons[0]);
    expect(setIsArtifactOpen).toHaveBeenCalledTimes(1);
    expect(setIsArtifactOpen).toHaveBeenCalledWith(false);
  });

  it("shows Open Form on mobile, opens the sheet once, handles node select with/without artifact, and reacts to viewport changes", () => {
    isDesktopMatch = false;
    mockSetSelectedNodeId.mockClear();
    const setIsArtifactOpen = vi.fn();
    mockUseWorkflowRunData.mockReturnValue(
      baseRunData({
        hasInteractiveUiGate: true,
        isArtifactOpen: true,
        setIsArtifactOpen,
        nodeStates: {
          n1: {
            status: "awaiting_review",
            reviewPhase: "after",
            artifact: { id: "art-1", type: "markdown", title: "Generated Spec", content: "# Spec" },
          },
        },
      }),
    );
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });

    render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    // No desktop preview mounted on mobile, and Open Form is visible
    expect(screen.queryAllByTestId("mock-run-artifact")).toHaveLength(0);
    const openFormBtn = screen.getByRole("button", { name: /Open Form/i });
    fireEvent.click(openFormBtn);

    // Sheet opens with single preview instance
    expect(screen.getAllByTestId("mock-run-artifact")).toHaveLength(1);

    // Close preview inside sheet
    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    expect(setIsArtifactOpen).toHaveBeenCalledWith(false);

    // Clicking canvas node with artifact opens sheet again
    fireEvent.click(screen.getByTestId("mock-readonly-canvas"));
    expect(mockSetSelectedNodeId).toHaveBeenCalledWith("n1");
    expect(screen.getAllByTestId("mock-run-artifact")).toHaveLength(1);

    // Closing via Escape triggers Sheet onOpenChange(false)
    fireEvent.keyDown(document.body, { key: "Escape" });

    // Viewport resize event switches to desktop
    act(() => {
      for (const listener of mediaListeners) {
        listener({ matches: true } as MediaQueryListEvent);
      }
    });
    expect(screen.getAllByTestId("mock-run-artifact")).toHaveLength(1);
  });

  it("handles missing matchMedia gracefully", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    mockUseWorkflowRunData.mockReturnValue(baseRunData());
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });
    render(<TooltipProvider><WorkflowRunDetailPage /></TooltipProvider>);
    expect(screen.getAllByTestId("mock-run-artifact")).toHaveLength(1);
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  it("shows loading before data resolves and calls notFound for missing data", () => {
    vi.mocked(notFound).mockClear();
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });
    mockUseWorkflowRunData.mockReturnValue(baseRunData({ isLoading: true }));
    const { rerender } = render(<WorkflowRunDetailPage />);
    expect(screen.queryByText("Live DAG Workflow")).not.toBeInTheDocument();

    mockUseWorkflowRunData.mockReturnValue(baseRunData({ run: null, workflow: null }));
    rerender(<WorkflowRunDetailPage />);
    expect(notFound).toHaveBeenCalled();
  });

  it("calls notFound when the run belongs to a different workflow (WF9-01)", () => {
    vi.mocked(notFound).mockClear();
    const mismatched = baseRunData();
    mismatched.run = { ...mismatched.run, workflowId: "wf-other" };
    mockUseWorkflowRunData.mockReturnValue(mismatched);
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });

    render(<WorkflowRunDetailPage />);
    expect(notFound).toHaveBeenCalled();
  });

  it("reports a loading error when the run exists but its workflow is missing", () => {
    mockUseWorkflowRunStream.mockReturnValue({ streamError: null, retryStart: mockRetryStart });
    mockUseWorkflowRunData.mockReturnValue(baseRunData({ workflow: null, loadError: "Workflow missing" }));
    render(<WorkflowRunDetailPage />);
    expect(screen.getByText("Workflow missing")).toBeInTheDocument();
  });

  it("renders load error retry button and stream retry button when pending start fails", () => {
    mockRetryLoad.mockClear();
    mockUseWorkflowRunData.mockReturnValue(
      baseRunData({ run: null, workflow: null, loadError: "Network timeout" }),
    );
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: null,
      retryStart: mockRetryStart,
    });

    const { rerender } = render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    expect(screen.getByText("Failed to load workflow run")).toBeInTheDocument();
    expect(screen.getByText("Network timeout")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRetryLoad).toHaveBeenCalledTimes(1);

    mockRetryStart.mockClear();
    const pendingData = baseRunData();
    pendingData.run = { ...pendingData.run, status: "pending" };
    mockUseWorkflowRunData.mockReturnValue(pendingData);
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: "Failed to dispatch workflow execution",
      retryStart: mockRetryStart,
    });

    rerender(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    expect(
      screen.getByText("Failed to dispatch workflow execution"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRetryStart).toHaveBeenCalledTimes(1);
  });

  it("reopens and selects the current gate node when clicking Open Form", () => {
    mockSetSelectedNodeId.mockClear();
    const setIsArtifactOpen = vi.fn();
    mockUseWorkflowRunData.mockReturnValue(
      baseRunData({
        hasInteractiveUiGate: true,
        isArtifactOpen: false,
        setIsArtifactOpen,
      }),
    );
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: null,
      retryStart: mockRetryStart,
    });

    render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Open Form/i }));
    expect(mockSetSelectedNodeId).toHaveBeenCalledWith("n1");
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);

    // Also covers when currentNodeId is absent (guards setSelectedNodeId)
    mockSetSelectedNodeId.mockClear();
    setIsArtifactOpen.mockClear();
    mockUseWorkflowRunData.mockReturnValue(
      baseRunData({
        run: {
          ...baseRunData().run,
          currentNodeId: null,
        },
        hasInteractiveUiGate: true,
        isArtifactOpen: false,
        setIsArtifactOpen,
      }),
    );
    render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /Open Form/i })[1]);
    expect(mockSetSelectedNodeId).not.toHaveBeenCalled();
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);
  });

  it("reopens desktop preview on node select and ignores pane clear (WF9-03)", () => {
    isDesktopMatch = true;
    mockSetSelectedNodeId.mockClear();
    const setIsArtifactOpen = vi.fn();
    mockUseWorkflowRunData.mockReturnValue(
      baseRunData({
        isArtifactOpen: false,
        setIsArtifactOpen,
      }),
    );
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: null,
      retryStart: mockRetryStart,
    });

    render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByTestId("mock-canvas-pane-clear"));
    expect(mockSetSelectedNodeId).toHaveBeenCalledWith(null);
    expect(setIsArtifactOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("mock-readonly-canvas"));
    expect(mockSetSelectedNodeId).toHaveBeenCalledWith("n1");
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);
  });

  it("opens mobile preview sheet for manual_trigger with input files or outputAttachmentId, and skips empty nodes (WF9-03)", () => {
    isDesktopMatch = false;
    const setIsArtifactOpen = vi.fn();
    const base = baseRunData();
    mockUseWorkflowRunStream.mockReturnValue({
      streamError: null,
      retryStart: mockRetryStart,
    });

    // manual_trigger with inputAttachmentIds
    mockUseWorkflowRunData.mockReturnValue({
      ...base,
      isArtifactOpen: false,
      setIsArtifactOpen,
      run: { ...base.run, inputAttachmentIds: ["att-csv-1"] },
      workflow: {
        ...base.workflow,
        nodes: [
          {
            id: "n1",
            type: "manual_trigger",
            name: "Manual Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: true,
            },
          },
        ],
      },
      nodeStates: { n1: { status: "completed" } },
    });

    const { rerender } = render(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByTestId("mock-readonly-canvas"));
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);

    // node with outputAttachmentId only
    setIsArtifactOpen.mockClear();
    mockUseWorkflowRunData.mockReturnValue({
      ...base,
      isArtifactOpen: false,
      setIsArtifactOpen,
      nodeStates: { n1: { status: "completed", outputAttachmentId: "out-1" } },
    });
    rerender(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByTestId("mock-readonly-canvas"));
    expect(setIsArtifactOpen).toHaveBeenCalledWith(true);

    // node with no artifact, no outputAttachmentId, and not a manual_trigger with inputs
    setIsArtifactOpen.mockClear();
    mockUseWorkflowRunData.mockReturnValue({
      ...base,
      isArtifactOpen: false,
      setIsArtifactOpen,
      nodeStates: { n1: { status: "completed" } },
    });
    rerender(
      <TooltipProvider>
        <WorkflowRunDetailPage />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByTestId("mock-readonly-canvas"));
    expect(setIsArtifactOpen).not.toHaveBeenCalled();
  });
});
