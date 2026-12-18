import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkflowRunsTab } from "@/components/workflows/editor/workflow-runs-tab";
import { ROUTES } from "@/config/routes";
import type { WorkflowRunItem } from "@/types/workflows/workflow";

const completed: WorkflowRunItem = {
  id: "run-1",
  workflowId: "workflow",
  userId: "user",
  status: "completed",
  triggerType: "manual",
  currentNodeId: null,
  dryRun: false,
  initialData: {},
  nodeStates: {},
  contextData: {},
  inputAttachmentIds: [],
  outputAttachmentIds: [],
  errorMessage: null,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

describe("Workflow history", () => {
  it("does not report an empty history until loading completes", () => {
    const { rerender } = render(<WorkflowRunsTab workflowId="workflow" runs={[]} isLoading />);
    expect(screen.queryByText("No runs yet.")).not.toBeInTheDocument();
    rerender(<WorkflowRunsTab workflowId="workflow" runs={[]} />);
    expect(screen.getByText("No runs yet.")).toBeInTheDocument();
  });

  it("links each result to its run and distinguishes a dry run from a webhook execution", () => {
    const runs: WorkflowRunItem[] = [
      completed,
      { ...completed, id: "run-2", status: "failed", triggerType: "webhook" },
      { ...completed, id: "run-3", status: "awaiting_review", dryRun: true },
    ];
    render(<WorkflowRunsTab workflowId="workflow" runs={runs} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    for (const [index, run] of runs.entries()) {
      expect(links[index]).toHaveAttribute("href", ROUTES.WORKFLOWS.AUTOMATIONS.runs("workflow", run.id));
      expect(within(links[index]).getByText(run.status.replaceAll("_", " "))).toBeInTheDocument();
      expect(within(links[index]).getByText(run.triggerType)).toBeInTheDocument();
    }
    expect(within(links[2]).getByText("Dry Run")).toBeInTheDocument();
    expect(screen.getAllByText("Dry Run")).toHaveLength(1);
  });
});
