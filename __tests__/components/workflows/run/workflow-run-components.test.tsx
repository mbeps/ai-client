import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ResizablePanelGroup } from "@/components/ui/resizable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkflowRunApprovalBanner } from "@/components/workflows/run/workflow-run-approval-banner";
import { WorkflowRunFilesSection } from "@/components/workflows/run/workflow-run-files-section";
import { WorkflowRunHeader } from "@/components/workflows/run/workflow-run-header";
import { WorkflowRunNodeCard } from "@/components/workflows/run/workflow-run-node-card";
import { WorkflowRunPreviewContent, WorkflowRunPreviewPane } from "@/components/workflows/run/workflow-run-preview-pane";
import { WorkflowRunTimeline } from "@/components/workflows/run/workflow-run-timeline";
import type { WorkflowNode, WorkflowNodeRunState } from "@/types/workflows/workflow";

const mockDownloadFile = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/utils/download-file", () => ({
  downloadFile: mockDownloadFile,
}));

vi.mock("sonner", () => ({
  toast: { error: mockToastError },
}));

vi.mock("@/components/chat/artifact-panel", () => ({
  ArtifactPanel: ({ artifact }: { artifact: { title: string } }) => (
    <div data-testid="mock-artifact-panel">{artifact.title}</div>
  ),
}));

const sampleNodes: WorkflowNode[] = [
  {
    id: "n1",
    type: "if_condition",
    name: "Check Total",
    position: { x: 0, y: 0 },
    data: {
      kind: "if_condition",
      variableName: "branch1",
      evaluationMode: "deterministic",
      logic: "and",
      rules: [],
    },
  },
  {
    id: "n2",
    type: "ai_step",
    name: "Generate Summary",
    position: { x: 300, y: 0 },
    data: {
      kind: "ai_step",
      variableName: "step1",
      prompt: "Summarize",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: true,
    },
  },
];

describe("Workflow Run Workbench Components", () => {
  it("switches graph view and downloads the final output without duplicate requests", async () => {
    const onViewModeChange = vi.fn();
    let completeDownload!: () => void;
    mockDownloadFile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        completeDownload = resolve;
      }),
    );

    render(
      <WorkflowRunHeader
        workflowId="wf-1"
        workflowName="Invoice Flow"
        status="completed"
        progress={100}
        dryRun={false}
        viewMode="timeline"
        onViewModeChange={onViewModeChange}
        outputAttachmentIds={["output"]}
        attachmentMeta={{ output: { url: "/output", name: "report.xlsx" } }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Graph View" }));
    expect(onViewModeChange).toHaveBeenCalledWith("graph");
    fireEvent.click(screen.getByRole("link", { name: "Download Final Result" }));
    expect(mockDownloadFile).toHaveBeenCalledWith("/output", "report.xlsx");
    fireEvent.click(screen.getByRole("link", { name: "Download Final Result" }));
    expect(mockDownloadFile).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Download Final Result")).toBeInTheDocument();
    completeDownload();
    await waitFor(() => expect(screen.getByRole("link", { name: "Download Final Result" })).not.toHaveAttribute("aria-disabled", "true"));
  });

  it("reports a failed final output download", async () => {
    mockDownloadFile.mockRejectedValueOnce(new Error("Unavailable"));
    render(
      <WorkflowRunHeader
        workflowId="wf-1"
        workflowName="Invoice Flow"
        status="failed"
        progress={50}
        dryRun={false}
        viewMode="timeline"
        onViewModeChange={vi.fn()}
        outputAttachmentIds={["output"]}
        attachmentMeta={{ output: { url: "/output", name: "report.xlsx" } }}
      />,
    );
    fireEvent.click(screen.getByRole("link", { name: "Download Final Result" }));
    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith("Failed to download output file"));
  });

  it("renders WorkflowRunApprovalBanner for review pause and submits approve/reject", () => {
    const onSubmitReview = vi.fn();
    render(
      <WorkflowRunApprovalBanner
        status="awaiting_review"
        currentNode={sampleNodes[1]}
        nodeState={{ status: "awaiting_review", reviewPhase: "after" }}
        onSubmitReview={onSubmitReview}
        onSubmitToolDecisions={vi.fn()}
        isSubmitting={false}
      />,
    );

    expect(screen.getByText(/Generate Summary/)).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText("Optional review feedback or guidance..."),
      { target: { value: "Looks good" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /Approve & Continue/i }));
    expect(onSubmitReview).toHaveBeenCalledWith(true, "Looks good");

    fireEvent.click(screen.getByRole("button", { name: /Reject & Stop/i }));
    expect(onSubmitReview).toHaveBeenCalledWith(false, "Looks good");
  });

  it("renders WorkflowRunApprovalBanner for tool execution approvals", () => {
    const onSubmitToolDecisions = vi.fn();
    render(
      <WorkflowRunApprovalBanner
        status="awaiting_tool_approval"
        currentNode={sampleNodes[1]}
        nodeState={{
          status: "awaiting_tool_approval",
          pendingToolApprovals: [
            {
              approvalId: "tc-1",
              toolCallId: "tc-1",
              toolName: "delete_row",
              serverId: "srv-1",
              serverName: "sheets",
              args: { row: 2 },
              signature: "delete_row:{}",
            },
          ],
        }}
        onSubmitReview={vi.fn()}
        onSubmitToolDecisions={onSubmitToolDecisions}
        isSubmitting={false}
      />,
    );

    expect(screen.getByText("delete_row")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Approve All & Resume/i }),
    );
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(true, { "tc-1": true });

    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit Decisions/i }));
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(true, { "tc-1": false });

    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit Decisions/i }));
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(true, { "tc-1": true });

    fireEvent.click(screen.getByRole("button", { name: /Reject & Stop/i }));
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(false, { "tc-1": false });
  });

  it("renders WorkflowRunNodeCard, WorkflowRunTimeline, Header, and PreviewPane", () => {
    const onSelectNode = vi.fn();
    const onViewModeChange = vi.fn();
    const nodeStates: Record<string, WorkflowNodeRunState> = {
      n1: {
        status: "completed",
        branchTaken: "true",
        conditionReasoning: "Total > 100",
      },
      n2: {
        status: "completed",
        summary: "Summary complete",
      },
    };

    render(
      <TooltipProvider>
        <div>
          <WorkflowRunHeader
            workflowId="wf-1"
            workflowName="Invoice Flow"
            status="completed"
            progress={100}
            dryRun={true}
            viewMode="graph"
            onViewModeChange={onViewModeChange}
          />
          <WorkflowRunNodeCard
            node={sampleNodes[0]}
            state={nodeStates.n1}
            isSelected={false}
            onClick={() => onSelectNode("n1")}
          />
          <WorkflowRunTimeline
            nodes={sampleNodes}
            nodeStates={nodeStates}
            selectedNodeId="n1"
            onSelectNode={onSelectNode}
          />
          <ResizablePanelGroup orientation="horizontal">
            <WorkflowRunPreviewPane
              isLoadingArtifact={false}
              currentArtifact={{
                id: "art-1",
                type: "markdown",
                title: "Invoice Report",
                content: "# Report",
              }}
              isArtifactOpen={true}
              onCloseArtifact={vi.fn()}
              selectedNodeId="n2"
            />
          </ResizablePanelGroup>
        </div>
      </TooltipProvider>,
    );

    expect(screen.getByText("Invoice Flow")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Select ${sampleNodes[1].name}` }));
    expect(onSelectNode).toHaveBeenCalledWith(sampleNodes[1].id);
    fireEvent.click(screen.getByRole("button", { name: /Timeline View/i }));
    expect(onViewModeChange).toHaveBeenCalledWith("timeline");
    expect(screen.getAllByText(/true/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId("mock-artifact-panel")).toHaveTextContent(
      "Invoice Report",
    );
  });

  it("renders WorkflowRunNodeCard with thinking tab, markdown body, tool traces, and canvas card", () => {
    const onCardClick = vi.fn();
    render(
      <TooltipProvider>
        <WorkflowRunNodeCard
          node={sampleNodes[1]}
          state={{
            status: "completed",
            summary:
              "<think>Checking car specs</think>\n\n**Added BMW 320d** to workbook.",
            toolCalls: [
              {
                toolCallId: "tc-1",
                toolName: "create_workbook",
                args: { name: "cars.xlsx" },
                result: { ok: true },
                status: "complete",
              },
            ],
            artifact: {
              id: "art-step-1",
              type: "spreadsheet",
              title: "Cars Workbook",
              content: "Brand,Model\nBMW,320d",
            },
            completedAt: "2026-11-23T18:00:00.000Z",
          }}
          isSelected={true}
          onClick={onCardClick}
        />
      </TooltipProvider>,
    );

    // Raw <think> tags should not appear in visible output; Thought process tab should
    expect(screen.queryByText(/<think>/)).not.toBeInTheDocument();
    const thoughtTrigger = screen.getByRole("button", {
      name: /Thought process/i,
    });
    expect(thoughtTrigger).toBeInTheDocument();

    // Toggling the thought process tab should reveal reasoning without triggering card onClick
    fireEvent.click(thoughtTrigger);
    expect(screen.getByText("Checking car specs")).toBeInTheDocument();
    expect(onCardClick).not.toHaveBeenCalled();

    // Markdown should render bold text cleanly
    const boldEl = screen.getByText("Added BMW 320d");
    expect(boldEl.tagName).toBe("STRONG");

    // Tool call should render via ToolTraceStep (not plain badge)
    expect(screen.getByText("create_workbook")).toBeInTheDocument();

    // Artifact should render via CanvasCard and clicking its toggle selects the node
    const toggleCanvasBtn = screen.getByRole("button", { name: /Close/i });
    fireEvent.click(toggleCanvasBtn);
    expect(onCardClick).toHaveBeenCalledTimes(1);

    // Keyboard activation on card header calls onClick without interfering with nested controls
    const headerTrigger = screen.getByRole("button", {
      name: /Select Generate Summary/i,
    });
    fireEvent.keyDown(headerTrigger, { key: "Enter" });
    fireEvent.keyDown(headerTrigger, { key: " " });
    expect(onCardClick).toHaveBeenCalledTimes(3);
  });

  it("shows toast error when WorkflowRunFilesSection fails to download a file", async () => {
    mockDownloadFile.mockRejectedValueOnce(new Error("Network error"));
    render(
      <WorkflowRunFilesSection
        inputAttachmentIds={["att-1"]}
        attachmentMeta={{ "att-1": { url: "https://example.com/a.xlsx", name: "a.xlsx" } }}
      />,
    );

    fireEvent.click(screen.getByText("a.xlsx"));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to download file");
    });
  });

  it("renders compact WorkflowRunApprovalBanner with Reject & Stop when hasInteractiveUiGate is true", () => {
    const onSubmitReview = vi.fn();
    render(
      <WorkflowRunApprovalBanner
        status="awaiting_review"
        currentNode={sampleNodes[1]}
        nodeState={{ status: "awaiting_review", reviewPhase: "after" }}
        hasInteractiveUiGate={true}
        onSubmitReview={onSubmitReview}
        onSubmitToolDecisions={vi.fn()}
        isSubmitting={false}
      />,
    );

    expect(
      screen.getByText(/Complete the form below to continue/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Approve & Continue/i }),
    ).not.toBeInTheDocument();
    const rejectBtn = screen.getByRole("button", { name: /Reject & Stop/i });
    expect(rejectBtn).toBeInTheDocument();
    fireEvent.click(rejectBtn);
    expect(onSubmitReview).toHaveBeenCalledWith(false);
    expect(
      screen.queryByRole("button", { name: /Open Form/i }),
    ).not.toBeInTheDocument();
  });

  it("shows Open Form button when interactive UI gate form is hidden or deselected", () => {
    const onOpenForm = vi.fn();
    render(
      <WorkflowRunApprovalBanner
        status="awaiting_review"
        currentNode={sampleNodes[1]}
        nodeState={{ status: "awaiting_review", reviewPhase: "after" }}
        hasInteractiveUiGate={true}
        isFormVisible={false}
        onOpenForm={onOpenForm}
        onSubmitReview={vi.fn()}
        onSubmitToolDecisions={vi.fn()}
        isSubmitting={false}
      />,
    );

    const openBtn = screen.getByRole("button", { name: /Open Form/i });
    fireEvent.click(openBtn);
    expect(onOpenForm).toHaveBeenCalledTimes(1);
  });

  it("handles tool approvals without approvalId or currentNode and applies review_required without gateId", async () => {
    const { applyReviewRequiredToNode } = await import(
      "@/components/workflows/run/apply-review-required-to-node"
    );
    expect(applyReviewRequiredToNode({}, "n1", "before")).toEqual({
      n1: { status: "awaiting_review", reviewPhase: "before" },
    });

    const onSubmitToolDecisions = vi.fn();
    render(
      <WorkflowRunApprovalBanner
        status="awaiting_tool_approval"
        currentNode={null}
        nodeState={{
          status: "awaiting_tool_approval",
          pendingToolApprovals: [
            {
              toolCallId: "tc-fallback",
              toolName: "read_file",
              serverId: "srv-1",
              serverName: "fs",
              args: {},
              signature: "read_file:{}",
            },
          ],
        }}
        onSubmitReview={vi.fn()}
        onSubmitToolDecisions={onSubmitToolDecisions}
        isSubmitting={false}
      />,
    );

    expect(
      screen.getByText("Tool Execution Approval Required"),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Approve All & Resume/i }),
    );
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(true, {
      "tc-fallback": true,
    });
  });
});

describe("Approval decisions", () => {
  it("submits entered review feedback and hides when the run is not waiting", () => {
    const onSubmitReview = vi.fn();
    const props = { onSubmitReview, onSubmitToolDecisions: vi.fn(), isSubmitting: false };
    const { rerender } = render(<WorkflowRunApprovalBanner status="awaiting_review" {...props} />);
    fireEvent.change(screen.getByPlaceholderText(/Optional review feedback/), { target: { value: "Confirm details" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject & Stop" }));
    expect(onSubmitReview).toHaveBeenCalledExactlyOnceWith(false, "Confirm details");
    rerender(<WorkflowRunApprovalBanner status="running" {...props} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([false, true])("sends mixed, allow-all, and deny-all decisions (uses legacy id=%s)", (legacy) => {
    const onSubmitToolDecisions = vi.fn();
    const item = { approvalId: legacy ? "" : "approval", toolCallId: "call", toolName: "lookup", args: { query: "calendar" }, serverId: "app", serverName: "Calendar", signature: "fixture" };
    const key = legacy ? "call" : "approval";
    render(<WorkflowRunApprovalBanner
      status="awaiting_tool_approval"
      currentNode={legacy ? null : {
        id: "node", type: "manual_trigger", name: "Start", position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "input" },
      }}
      nodeState={{ status: "awaiting_tool_approval", pendingToolApprovals: [item, { ...item, approvalId: "second", toolCallId: "second-call" }] }}
      onSubmitReview={vi.fn()} onSubmitToolDecisions={onSubmitToolDecisions} isSubmitting={false}
    />);
    fireEvent.click(screen.getAllByRole("button", { name: "Deny" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Submit Decisions" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(1, true, { [key]: false, second: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Allow" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Submit Decisions" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(2, true, { [key]: true, second: true });
    fireEvent.click(screen.getByRole("button", { name: "Approve All & Resume" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(3, true, { [key]: true, second: true });
    fireEvent.click(screen.getByRole("button", { name: "Reject & Stop" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(4, false, { [key]: false, second: false });
  });
});

describe("Workflow run outputs", () => {
  it("offers only the last result, blocks concurrent downloads and allows retry", async () => {
    const onViewModeChange = vi.fn();
    const pending = Promise.withResolvers<void>();
    mockDownloadFile.mockReset().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined);
    const meta = { url: "https://example.test/result", name: "result.csv" };
    render(<WorkflowRunHeader
      workflowId="wf" workflowName="Summary" status="completed" progress={100}
      dryRun={false} viewMode="timeline" onViewModeChange={onViewModeChange}
      outputAttachmentIds={["older", "final"]} attachmentMeta={{ final: meta }}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Graph View" }));
    expect(onViewModeChange).toHaveBeenCalledExactlyOnceWith("graph");
    const link = screen.getByRole("link", { name: "Download Final Result" });
    expect(link).toHaveAttribute("download", meta.name);
    fireEvent.click(link);
    fireEvent.click(link);
    expect(mockDownloadFile).toHaveBeenCalledExactlyOnceWith(meta.url, meta.name);
    await act(async () => pending.reject(new Error("Network down")));
    expect(mockToastError).toHaveBeenCalledWith("Failed to download output file");
    await act(async () => { fireEvent.click(link); });
    expect(mockDownloadFile).toHaveBeenCalledTimes(2);
  });

  it("omits missing file metadata and retains the original ordinal for unnamed outputs", () => {
    const { rerender } = render(<WorkflowRunFilesSection attachmentMeta={{}} />);
    expect(screen.queryByText("Output Files")).not.toBeInTheDocument();
    rerender(<WorkflowRunFilesSection
      attachmentMeta={{ file: { name: "", url: "https://example.test/file" } }}
      outputAttachmentIds={["missing", "file"]}
    />);
    expect(screen.getByRole("link", { name: "Output 2" })).toHaveAttribute("href", "https://example.test/file");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it.each([
    [true, null, "Loading artifact preview..."],
    [false, null, "Select a node from the live graph or timeline to inspect its output artifact."],
    [false, "node", "This node has not produced a Canvas artifact."],
  ] as const)("shows the relevant empty preview (loading=%s, node=%s)", (loading, node, text) => {
    render(<WorkflowRunPreviewContent isLoadingArtifact={loading} currentArtifact={null}
      isArtifactOpen onCloseArtifact={vi.fn()} selectedNodeId={node} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByTestId("mock-artifact-panel")).not.toBeInTheDocument();
  });

  it("selects a pending node with Enter or Space but ignores bubbled and unrelated keys", () => {
    const select = vi.fn();
    render(<WorkflowRunNodeCard node={sampleNodes[0]} isSelected={false} onClick={select} />);
    expect(screen.getByText("pending")).toBeInTheDocument();
    const header = screen.getByRole("button", { name: "Select Check Total" });
    fireEvent.keyDown(header, { key: "Escape" });
    fireEvent.keyDown(screen.getByText("Check Total"), { key: "Enter" });
    expect(select).not.toHaveBeenCalled();
    fireEvent.keyDown(header, { key: "Enter" });
    fireEvent.keyDown(header, { key: " " });
    expect(select).toHaveBeenCalledTimes(2);
  });

  it("renders a false branch, HTTP failure and tool trace without a reasoning summary", () => {
    const select = vi.fn();
    render(<TooltipProvider><WorkflowRunNodeCard node={sampleNodes[1]} isSelected={false} onClick={select}
      state={{
        status: "failed", branchTaken: "false", errorMessage: "Access denied",
        httpResponse: { status: 403, statusText: "Forbidden", body: "", headers: {} },
        toolCalls: [{ toolCallId: "call", toolName: "check_access", status: "complete", args: {} }],
      }}
    /></TooltipProvider>);
    expect(screen.getByText("Branch: false")).toBeInTheDocument();
    expect(screen.getByText("HTTP 403 Forbidden")).toBeInTheDocument();
    expect(screen.getByText("Access denied")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("group"));
    expect(select).toHaveBeenCalledOnce();
  });
});
