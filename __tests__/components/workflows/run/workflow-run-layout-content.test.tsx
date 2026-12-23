import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { JobsStatCards } from "@/components/jobs/jobs-stat-cards";
import { WorkflowRunCard } from "@/components/workflows/editor/workflow-run-card";
import type { WorkflowRunItem } from "@/types/workflows/workflow";

describe("Responsive run and job summaries", () => {
  it("keeps a dry run's status, trigger and destination available", () => {
    const run: WorkflowRunItem = {
      id: "run-1",
      workflowId: "workflow-1",
      userId: "user-1",
      triggerType: "manual",
      status: "completed",
      currentNodeId: null,
      dryRun: true,
      initialData: {},
      nodeStates: {},
      contextData: {},
      inputAttachmentIds: [],
      outputAttachmentIds: [],
      errorMessage: null,
      createdAt: new Date("2026-12-19T12:00:00Z"),
      updatedAt: new Date("2026-12-19T12:00:00Z"),
    };

    render(<WorkflowRunCard run={run} workflowId="workflow-1" />);
    expect(screen.getByText("Dry Run")).toBeVisible();
    expect(screen.getByText("completed")).toBeVisible();
    expect(screen.getByText("manual")).toBeVisible();
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/workflow-builder/workflow-1/run-1",
    );
  });

  it("exposes job labels and counts and changes the selected filter", () => {
    const onTabChange = vi.fn();
    render(
      <JobsStatCards
        counts={{ running: 3, queued: 2, completed: 123, failed: 1 }}
        activeTab="running"
        onTabChange={onTabChange}
      />,
    );

    const completed = screen.getByRole("tab", { name: "Completed jobs, 123 total" });
    expect(completed).toHaveTextContent("Completed");
    expect(completed).toHaveTextContent("123");
    fireEvent.click(completed);
    expect(onTabChange).toHaveBeenCalledWith("completed");
  });

  it.each(["failed", "running"] as const)(
    "renders a non-dry %s run",
    (status) => {
      const run: WorkflowRunItem = {
        id: "run-2",
        workflowId: "workflow-1",
        userId: "user-1",
        triggerType: "webhook",
        status,
        currentNodeId: null,
        dryRun: false,
        initialData: {},
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
        errorMessage: null,
        createdAt: new Date("2026-12-19T12:00:00Z"),
        updatedAt: new Date("2026-12-19T12:00:00Z"),
      };
      render(<WorkflowRunCard run={run} workflowId="workflow-1" />);
      expect(screen.getByText(status)).toBeVisible();
      expect(screen.getByText("webhook")).toBeVisible();
      expect(screen.queryByText("Dry Run")).not.toBeInTheDocument();
    },
  );

  it("shows pending approvals and handles omitted counts", () => {
    const onTabChange = vi.fn();
    const { rerender } = render(
      <JobsStatCards
        counts={{ running: 3, queued: 2, completed: 1, failed: 0 }}
        activeTab="running"
        awaitingApprovalCount={2}
        onTabChange={onTabChange}
      />,
    );
    expect(screen.getByText("2 awaiting")).toBeInTheDocument();
    rerender(
      <JobsStatCards
        counts={{} as Parameters<typeof JobsStatCards>[0]["counts"]}
        activeTab="queued"
        onTabChange={onTabChange}
      />,
    );
    expect(screen.getByRole("tab", { name: "Queued jobs, 0 total" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    cleanup();
  });

});
