import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { JobRunCard } from "@/components/jobs/job-run-card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { JobItem } from "@/types/jobs";

const render = (ui: React.ReactElement) =>
  rtlRender(<TooltipProvider>{ui}</TooltipProvider>);

function createBaseJob(overrides: Partial<JobItem> = {}): JobItem {
  return {
    id: "run-1",
    functionId: "wf-fn",
    functionName: "Workflow Runner",
    eventName: "workflows/execute.run",
    type: "workflow",
    title: "Test Workflow",
    status: "RUNNING",
    queuedAt: "2026-09-28T10:00:00Z",
    startedAt: "2026-09-28T10:00:01Z",
    endedAt: null,
    url: "/workflows/wf-1/run-1",
    ...overrides,
  };
}

describe("JobRunCard", () => {
  it("resets JobApprovalPanel feedback state when workflow-review gateId or nodeId changes", () => {
    const onCancel = vi.fn();
    const onApproveWorkflowReview = vi.fn();
    const onSubmitToolDecisions = vi.fn();

    const { rerender } = render(
      <JobRunCard
        job={createBaseJob({
          approval: {
            kind: "workflow-review",
            runId: "run-1",
            nodeId: "node-1",
            nodeName: "Review Step 1",
            gateId: "gate-1",
            reviewPhase: "before",
          },
        })}
        onCancel={onCancel}
        onApproveWorkflowReview={onApproveWorkflowReview}
        onSubmitToolDecisions={onSubmitToolDecisions}
      />,
    );

    const input = screen.getByLabelText("Review feedback") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Looks good for gate 1" } });
    expect(input.value).toBe("Looks good for gate 1");

    // Advance to a new approval round (different gateId)
    rerender(
      <TooltipProvider>
        <JobRunCard
          job={createBaseJob({
            approval: {
              kind: "workflow-review",
              runId: "run-1",
              nodeId: "node-1",
              nodeName: "Review Step 1",
              gateId: "gate-2",
              reviewPhase: "after",
            },
          })}
          onCancel={onCancel}
          onApproveWorkflowReview={onApproveWorkflowReview}
          onSubmitToolDecisions={onSubmitToolDecisions}
        />
      </TooltipProvider>,
    );

    expect((screen.getByLabelText("Review feedback") as HTMLInputElement).value).toBe(
      "",
    );
  });

  it("resets JobApprovalPanel toolDecisions state when chat-tool pendingApprovals change across rounds", () => {
    const onCancel = vi.fn();
    const onApproveWorkflowReview = vi.fn();
    const onSubmitToolDecisions = vi.fn();

    const { rerender } = render(
      <JobRunCard
        job={createBaseJob({
          type: "chat",
          approval: {
            kind: "chat-tool",
            assistantMessageId: "asst-1",
            pendingApprovals: [
              {
                approvalId: "app-1",
                toolCallId: "tc-1",
                toolName: "tool_a",
                args: {},
                signature: "sig-1",
              },
              {
                approvalId: "app-2",
                toolCallId: "tc-2",
                toolName: "tool_b",
                args: {},
                signature: "sig-2",
              },
            ],
          },
        })}
        onCancel={onCancel}
        onApproveWorkflowReview={onApproveWorkflowReview}
        onSubmitToolDecisions={onSubmitToolDecisions}
      />,
    );

    // Deny app-1 in round 1
    const denyButtons = screen.getAllByRole("button", { name: /^Deny$/i });
    fireEvent.click(denyButtons[0]);

    // Rerender with round 2 approvals (even with same assistantMessageId)
    rerender(
      <TooltipProvider>
        <JobRunCard
          job={createBaseJob({
            type: "chat",
            approval: {
              kind: "chat-tool",
              assistantMessageId: "asst-1",
              pendingApprovals: [
                {
                  approvalId: "app-3",
                  toolCallId: "tc-3",
                  toolName: "tool_c",
                  args: {},
                  signature: "sig-3",
                },
                {
                  approvalId: "app-4",
                  toolCallId: "tc-4",
                  toolName: "tool_d",
                  args: {},
                  signature: "sig-4",
                },
              ],
            },
          })}
          onCancel={onCancel}
          onApproveWorkflowReview={onApproveWorkflowReview}
          onSubmitToolDecisions={onSubmitToolDecisions}
        />
      </TooltipProvider>,
    );

    // Submit should default both new approvals to true (fresh state)
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }));
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "chat-tool" }),
      true,
      [
        { approvalId: "app-3", approved: true },
        { approvalId: "app-4", approved: true },
      ],
    );
  });

  it("resets JobApprovalPanel state when workflow-tool gateId or approvals change", () => {
    const onCancel = vi.fn();
    const onApproveWorkflowReview = vi.fn();
    const onSubmitToolDecisions = vi.fn();

    const { rerender } = render(
      <JobRunCard
        job={createBaseJob({
          approval: {
            kind: "workflow-tool",
            runId: "run-1",
            nodeId: "node-1",
            pendingApprovals: [
              {
                approvalId: "wf-app-1",
                toolCallId: "tc-1",
                toolName: "send_email",
                args: {},
                signature: "sig-1",
              },
            ],
          },
        })}
        onCancel={onCancel}
        onApproveWorkflowReview={onApproveWorkflowReview}
        onSubmitToolDecisions={onSubmitToolDecisions}
      />,
    );

    rerender(
      <TooltipProvider>
        <JobRunCard
          job={createBaseJob({
            approval: {
              kind: "workflow-tool",
              runId: "run-1",
              nodeId: "node-1",
              gateId: "gate-2",
              pendingApprovals: [
                {
                  approvalId: "wf-app-2",
                  toolCallId: "tc-2",
                  toolName: "send_email",
                  args: {},
                  signature: "sig-2",
                },
              ],
            },
          })}
          onCancel={onCancel}
          onApproveWorkflowReview={onApproveWorkflowReview}
          onSubmitToolDecisions={onSubmitToolDecisions}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Approve$/i }));
    expect(onSubmitToolDecisions).toHaveBeenCalledWith(
      expect.objectContaining({ gateId: "gate-2" }),
      true,
      [{ approvalId: "wf-app-2", approved: true }],
    );
  });
});
