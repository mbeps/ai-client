import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowItem,
} from "@/types/workflows/workflow";

const mockReplace = vi.hoisted(() => vi.fn());
const mockRefresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
    push: vi.fn(),
  }),
}));

const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const mockUseSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { useSession: mockUseSession },
}));

const mockRemoveShare = vi.hoisted(() => vi.fn());
vi.mock("@/actions/sharing/remove-share", () => ({
  removeShare: mockRemoveShare,
}));

vi.mock("@/actions/workflows/delete-workflow", () => ({
  deleteWorkflow: vi.fn(),
}));
vi.mock("@/actions/workflows/rename-workflow", () => ({
  renameWorkflow: vi.fn(),
}));
vi.mock("@/components/sharing/sharing-panel", () => ({
  SharingPanel: ({ kind, id }: { kind: string; id: string }) => (
    <div data-testid="sharing-panel">
      {kind}:{id}
    </div>
  ),
}));
vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: () => <div data-testid="mock-markdown-editor" />,
}));
vi.mock("@/components/workflows/editor/workflow-runs-tab", () => ({
  WorkflowRunsTab: () => <div data-testid="mock-runs-tab" />,
}));
vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: () => <div data-testid="mock-tool-picker" />,
}));
vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: () => <div data-testid="mock-kb-picker" />,
}));
vi.mock("@/components/shared/skills-config-tab", () => ({
  SkillsConfigTab: () => <div data-testid="mock-skills-tab" />,
}));
vi.mock("@/components/shared/subagent-picker", () => ({
  SubagentPicker: () => <div data-testid="mock-subagent-picker" />,
}));
vi.mock("@/components/workflows/editor/workflow-config-tab", () => ({
  WorkflowConfigTab: () => <div data-testid="mock-config-tab" />,
}));
vi.mock("@/components/workflows/canvas/workflow-canvas", () => ({
  WorkflowCanvas: ({
    readOnly,
    onRunWorkflow,
  }: {
    readOnly?: boolean;
    onRunWorkflow?: () => void;
  }) => (
    <div
      data-testid="mock-canvas"
      data-readonly={String(Boolean(readOnly))}
      data-can-run={String(Boolean(onRunWorkflow))}
    />
  ),
}));

import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkflowCard } from "@/components/workflows/editor/workflow-card";
import { WorkflowEditorHeader } from "@/components/workflows/editor/workflow-editor-header";
import { WorkflowEditorTabs } from "@/components/workflows/editor/workflow-editor-tabs";
import { WorkflowOptions } from "@/components/workflows/editor/workflow-options";
import { WorkflowScopeFilter } from "@/components/workflows/editor/workflow-scope-filter";

function makeWorkflow(overrides: Partial<WorkflowItem> = {}): WorkflowItem {
  return {
    id: "wf-1",
    userId: "owner-1",
    name: "Shared DAG",
    description: "Automation",
    tools: [],
    skillMode: "dynamic",
    skillIds: [],
    knowledgeBaseIds: [],
    subagentIds: [],
    requiresFileUpload: false,
    canvasConfig: DEFAULT_WORKFLOW_CANVAS_CONFIG,
    approvalConfig: DEFAULT_WORKFLOW_APPROVAL_CONFIG,
    nodeCount: 2,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

describe("Phase 3 Workflow Sharing UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseSession.mockReturnValue({ data: { user: { id: "user-b" } } });
  });

  it("renders SharedByBadge and read-only actions on WorkflowCard for viewer", () => {
    render(
      <TooltipProvider>
        <WorkflowCard
          workflow={makeWorkflow({
            access: { role: "viewer", ownerId: "owner-1", ownerName: "Alex" },
          })}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText(/Shared by Alex · Viewer/)).toBeInTheDocument();
    expect(screen.getByLabelText("View Workflow")).toBeInTheDocument();
    expect(screen.queryByLabelText("View Runs")).not.toBeInTheDocument();
  });

  it("shows View Runs for user role on WorkflowCard", () => {
    render(
      <TooltipProvider>
        <WorkflowCard
          workflow={makeWorkflow({
            access: { role: "user", ownerId: "owner-1", ownerName: "Alex" },
          })}
        />
      </TooltipProvider>,
    );

    expect(screen.getByLabelText("View Workflow")).toBeInTheDocument();
    expect(screen.getByLabelText("View Runs")).toBeInTheDocument();
  });

  it("shows Leave share on WorkflowOptions for non-owners and refreshes on success", async () => {
    mockRemoveShare.mockResolvedValueOnce({ ok: true, value: undefined });
    render(
      <WorkflowOptions
        workflow={makeWorkflow({
          access: { role: "editor", ownerId: "owner-1", ownerName: "Alex" },
        })}
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button"));
    const leaveItem = await screen.findByText("Leave share");
    expect(screen.getByText("Rename Workflow")).toBeInTheDocument();
    expect(screen.queryByText("Delete Workflow")).not.toBeInTheDocument();
    expect(screen.queryByText("Export Workflow")).not.toBeInTheDocument();

    fireEvent.click(leaveItem);
    await waitFor(() => {
      expect(mockRemoveShare).toHaveBeenCalledWith({
        kind: "workflow",
        id: "wf-1",
        granteeId: "user-b",
      });
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("Left shared workflow");
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("shows error toast when Leave share fails", async () => {
    mockRemoveShare.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Boom" },
    });
    render(
      <WorkflowOptions
        workflow={makeWorkflow({
          access: { role: "viewer", ownerId: "owner-1", ownerName: "Alex" },
        })}
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button"));
    const leaveItem = await screen.findByText("Leave share");
    expect(screen.queryByText("Rename Workflow")).not.toBeInTheDocument();
    fireEvent.click(leaveItem);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Boom");
    });
  });

  it("hides save and run buttons in WorkflowEditorHeader according to role", () => {
    render(
      <WorkflowEditorHeader
        isNew={false}
        name="Shared DAG"
        nodeCount={2}
        access={{ role: "viewer", ownerId: "owner-1", ownerName: "Alex" }}
        canRun={false}
        canSave={false}
        runDialogOpen={false}
        onRunDialogOpenChange={vi.fn()}
        requiresFileUpload={false}
        runFiles={[]}
        onRunFilesChange={vi.fn()}
        initialInputJson="{}"
        onInitialInputJsonChange={vi.fn()}
        dryRun={false}
        onDryRunChange={vi.fn()}
        onStartRun={vi.fn()}
        isStartingRun={false}
        disabledRun={false}
        onSave={vi.fn()}
        isSaving={false}
        disabledSave={false}
      />,
    );

    expect(screen.getByText(/Shared by Alex · Viewer/)).toBeInTheDocument();
    expect(screen.queryByText("Save Workflow")).not.toBeInTheDocument();
    expect(screen.queryByText("Run Workflow")).not.toBeInTheDocument();
  });

  it("configures read-only canvas and hides owner tabs for viewer in WorkflowEditorTabs", () => {
    render(
      <WorkflowEditorTabs
        activeTab="canvas"
        onActiveTabChange={vi.fn()}
        isNew={false}
        workflowId="wf-1"
        access={{ role: "viewer", ownerId: "owner-1", ownerName: "Alex" }}
        nodes={[]}
        edges={[]}
        onNodesChange={vi.fn()}
        onEdgesChange={vi.fn()}
        onAddNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onAutoLayout={vi.fn()}
        onRunWorkflow={vi.fn()}
        globalContext=""
        onGlobalContextChange={vi.fn()}
        knowledgebases={[]}
        knowledgeBaseIds={new Set()}
        onSelectKnowledgebases={vi.fn()}
        mcpServers={[]}
        tools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelectTools={vi.fn()}
        canvasConfig={DEFAULT_WORKFLOW_CANVAS_CONFIG}
        onCanvasConfigChange={vi.fn()}
        skillMode="dynamic"
        onSkillModeChange={vi.fn()}
        skillIds={new Set()}
        onSelectSkills={vi.fn()}
        skills={[]}
        onSave={vi.fn()}
        isSaving={false}
        runs={[]}
        isLoadingRuns={false}
        name="Shared DAG"
        onNameChange={vi.fn()}
        description=""
        onDescriptionChange={vi.fn()}
        modelId=""
        onModelIdChange={vi.fn()}
        requiresFileUpload={false}
        onRequiresFileUploadChange={vi.fn()}
        onDelete={vi.fn()}
        isDeleting={false}
      />,
    );

    const canvas = screen.getByTestId("mock-canvas");
    expect(canvas).toHaveAttribute("data-readonly", "true");
    expect(canvas).toHaveAttribute("data-can-run", "false");
    expect(screen.queryByRole("tab", { name: "Sharing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Danger Zone" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Runs" })).not.toBeInTheDocument();
  });

  it("navigates scope URLs via WorkflowScopeFilter", () => {
    render(<WorkflowScopeFilter value="all" />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Shared with me" }));
    expect(mockReplace).toHaveBeenCalledWith("/workflow-builder?scope=shared");
  });
});
