import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkflowRunCard } from "@/components/workflows/editor/workflow-run-card";
import type { WorkflowRunItem } from "@/types/workflows/workflow";

function makeRun(overrides: Partial<WorkflowRunItem> = {}): WorkflowRunItem {
  return {
    id: "run-1",
    workflowId: "wf-1",
    status: "completed",
    triggerType: "manual",
    dryRun: false,
    currentNodeId: null,
    input: {},
    nodeStates: {},
    inputAttachmentIds: [],
    outputAttachmentIds: [],
    errorMessage: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("WorkflowRunCard", () => {
  it("renders completed, failed, and awaiting-review statuses and the dry-run badge", () => {
    const { rerender } = render(
      <WorkflowRunCard run={makeRun({ status: "completed", dryRun: true })} workflowId="wf-1" />,
    );
    expect(screen.getByText("completed")).toBeInTheDocument();
    expect(screen.getByText("Dry Run")).toBeInTheDocument();

    rerender(<WorkflowRunCard run={makeRun({ status: "failed" })} workflowId="wf-1" />);
    expect(screen.getByText("failed")).toBeInTheDocument();
    expect(screen.queryByText("Dry Run")).not.toBeInTheDocument();

    rerender(<WorkflowRunCard run={makeRun({ status: "awaiting_review" })} workflowId="wf-1" />);
    expect(screen.getByText("awaiting review")).toBeInTheDocument();
  });
});
