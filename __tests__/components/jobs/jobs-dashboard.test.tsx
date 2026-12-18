import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondToToolApproval } from "@/actions/chats/respond-to-tool-approval";
import { cancelJob } from "@/actions/jobs/cancel-job";
import { listJobs } from "@/actions/jobs/list-jobs";
import { approveWorkflowRunAction } from "@/actions/workflow-runs/approve-workflow-run";
import { JobsView } from "@/components/jobs/jobs-view";
import { JobRunCard } from "@/components/jobs/job-run-card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { JobApprovalInfo, JobItem } from "@/types/jobs";

vi.mock("@/actions/jobs/list-jobs", () => ({ listJobs: vi.fn() }));
vi.mock("@/actions/jobs/cancel-job", () => ({ cancelJob: vi.fn() }));
vi.mock("@/actions/chats/respond-to-tool-approval", () => ({
  respondToToolApproval: vi.fn(),
}));
vi.mock("@/actions/workflow-runs/approve-workflow-run", () => ({
  approveWorkflowRunAction: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const result = (jobs: JobItem[], offline = false, error?: string) => ({
  ok: true as const,
  value: { jobs, offline, error },
});
const failure = (message: string) => ({
  ok: false as const,
  error: { code: "INTERNAL" as const, message, ref: "fixture" },
});

function job(overrides: Partial<JobItem> = {}): JobItem {
  return {
    id: "job",
    functionId: "chat",
    functionName: "Chat job",
    eventName: "job/run",
    type: "chat",
    title: "Editing a draft",
    status: "RUNNING",
    queuedAt: "2026-12-16T10:00:00Z",
    startedAt: "2026-12-16T10:01:00Z",
    endedAt: null,
    entityId: "entity",
    ...overrides,
  };
}

const review: JobApprovalInfo = {
  kind: "workflow-review",
  runId: "run",
  nodeId: "node",
  gateId: "gate",
  nodeName: "Verify",
};
const pendingApprovals = [
  {
    approvalId: "approval",
    toolCallId: "call",
    toolName: "lookup",
    serverId: "server",
    serverName: "Calendar",
    args: {},
    signature: "fixture",
  },
];

function dashboard(searchParams?: string) {
  return render(
    <NuqsTestingAdapter searchParams={searchParams}>
      <JobsView />
    </NuqsTestingAdapter>,
  );
}

describe("Background jobs dashboard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(listJobs).mockResolvedValue(result([]));
  });

  it("filters by deep-linked status and search, then shows all and can stop auto-refresh", async () => {
    vi.mocked(listJobs).mockResolvedValue(
      result([
        job(),
        job({ id: "queued", status: "QUEUED", title: "Scheduled report" }),
      ]),
    );
    const user = userEvent.setup();
    dashboard("status=queued");
    expect(await screen.findByText("Scheduled report")).toBeInTheDocument();
    expect(screen.queryByText("Editing a draft")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Queued jobs/ }));
    expect(await screen.findByText("Editing a draft")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(/search jobs/i), "scheduled");
    expect(screen.queryByText("Editing a draft")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByPlaceholderText(/search jobs/i)).toHaveValue("");
    expect(screen.getByText("Scheduled report")).toBeInTheDocument();
    const auto = screen.getByRole("switch", { name: "Auto-refresh" });
    await user.click(auto);
    expect(auto).not.toBeChecked();
  });

  it("shows completed jobs alongside running jobs when Show all is pressed", async () => {
    const user = userEvent.setup();
    vi.mocked(listJobs).mockResolvedValue(
      result([
        job(),
        job({ id: "done", status: "COMPLETED", title: "Done report" }),
      ]),
    );
    dashboard();
    expect(await screen.findByText("Editing a draft")).toBeInTheDocument();
    expect(screen.queryByText("Done report")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Show all/i }));
    expect(await screen.findByText("Done report")).toBeInTheDocument();
  });

  it("retries an offline listing and reports manual refresh failures", async () => {
    const user = userEvent.setup();
    vi.mocked(listJobs)
      .mockResolvedValueOnce(result([], true, "Offline"))
      .mockResolvedValueOnce({
        ok: true,
        value: { jobs: undefined!, error: "Partial list" },
      })
      .mockResolvedValueOnce(failure("Refused"))
      .mockResolvedValueOnce(failure(""))
      .mockRejectedValueOnce(new Error("Network error"))
      .mockRejectedValueOnce("unknown failure");
    dashboard();
    const retry = await screen.findByRole("button", { name: "Retry" });
    await user.click(retry);
    expect(toast.error).toHaveBeenNthCalledWith(1, "Partial list");
    for (const [i, expected] of [
      "Refused",
      "Failed to load jobs",
      "Network error",
      "Failed to load jobs",
    ].entries()) {
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenNthCalledWith(i + 2, expected),
      );
    }
  });

  it.each([
    ["chat", { chatId: "entity" }],
    ["workflow", { workflowRunId: "entity" }],
    ["translation", { translationId: "entity" }],
  ] as const)(
    "sends the right entity ID and refreshes after cancelling a %s job",
    async (type, target) => {
      vi.mocked(listJobs).mockResolvedValueOnce(result([job({ type })]));
      vi.mocked(cancelJob).mockResolvedValueOnce({
        ok: true,
        value: undefined,
      });
      const user = userEvent.setup();
      dashboard();
      await user.click(await screen.findByRole("button", { name: "Cancel" }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Keep Running",
        }),
      );
      expect(cancelJob).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Cancel Job",
        }),
      );
      expect(cancelJob).toHaveBeenCalledExactlyOnceWith(
        "job",
        expect.objectContaining(target),
      );
      await waitFor(() =>
        expect(screen.queryByText("Editing a draft")).not.toBeInTheDocument(),
      );
      expect(toast.success).toHaveBeenCalledWith(
        "Job run cancelled successfully",
      );
    },
  );

  it.each([
    [failure("Not permitted"), "Not permitted", false],
    [failure(""), "Failed to cancel job", false],
    [new Error("Connection lost"), "Connection lost", true],
    ["connection lost", "Failed to cancel job", true],
  ])(
    "keeps the confirmation available after a failed cancellation (%j)",
    async (response, expected, rejected) => {
      vi.mocked(listJobs).mockResolvedValueOnce(result([job()]));
      const task = Promise.withResolvers<any>();
      vi.mocked(cancelJob).mockReturnValueOnce(task.promise);
      const user = userEvent.setup();
      dashboard();
      await user.click(await screen.findByRole("button", { name: "Cancel" }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Cancel Job",
        }),
      );
      expect(
        await screen.findByRole("button", { name: "Cancelling..." }),
      ).toBeDisabled();
      await act(async () => {
        if (rejected) task.reject(response);
        else task.resolve(response);
      });
      expect(toast.error).toHaveBeenCalledWith(expected);
      expect(screen.getByRole("button", { name: "Cancel Job" })).toBeEnabled();
    },
  );

  it.each([true, false])(
    "sends review feedback and refreshes after recording the decision (%s)",
    async (approved) => {
      const user = userEvent.setup();
      vi.mocked(listJobs).mockResolvedValueOnce(
        result([job({ type: "workflow", approval: review })]),
      );
      vi.mocked(approveWorkflowRunAction).mockResolvedValueOnce({
        ok: true,
        value: undefined,
      });
      dashboard();
      await user.type(
        await screen.findByRole("textbox", { name: "Review feedback" }),
        " Some notes ",
      );
      await user.click(
        screen.getByRole("button", { name: approved ? "Approve" : "Reject" }),
      );
      expect(approveWorkflowRunAction).toHaveBeenCalledExactlyOnceWith({
        runId: "run",
        nodeId: "node",
        gateId: "gate",
        approved,
        feedback: "Some notes",
      });
      expect(toast.success).toHaveBeenCalledWith(
        approved
          ? "Approval submitted — resuming workflow"
          : "Run rejected and stopped",
      );
    },
  );

  it.each([
    [failure("Approval failed"), "Approval failed", false],
    [failure(""), "Failed to submit approval", false],
    [new Error("Connection lost"), "Connection lost", true],
    ["connection lost", "Failed to submit approval", true],
  ])(
    "leaves the approval visible and reports a failed review (%j)",
    async (response, expected, rejected) => {
      const user = userEvent.setup();
      vi.mocked(listJobs).mockResolvedValueOnce(
        result([job({ type: "workflow", approval: review })]),
      );
      const task = Promise.withResolvers<any>();
      vi.mocked(approveWorkflowRunAction).mockReturnValueOnce(task.promise);
      dashboard();
      await user.click(await screen.findByRole("button", { name: "Approve" }));
      await act(async () => {
        if (rejected) task.reject(response);
        else task.resolve(response);
      });
      expect(toast.error).toHaveBeenCalledWith(expected);
      expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    },
  );

  it.each(["workflow-tool", "chat-tool"] as const)(
    "routes %s decisions to the right action",
    async (kind) => {
      const user = userEvent.setup();
      const approval: JobApprovalInfo =
        kind === "workflow-tool"
          ? {
              kind,
              runId: "run",
              nodeId: "node",
              gateId: "gate",
              pendingApprovals,
            }
          : { kind, assistantMessageId: "assistant", pendingApprovals };
      vi.mocked(listJobs).mockResolvedValueOnce(result([job({ approval })]));
      vi.mocked(approveWorkflowRunAction).mockResolvedValueOnce({
        ok: true,
        value: undefined,
      });
      vi.mocked(respondToToolApproval).mockResolvedValueOnce({
        ok: true,
        value: undefined,
      });
      dashboard();
      const allowed = kind === "workflow-tool";
      await user.click(
        await screen.findByRole("button", {
          name: allowed ? "Approve" : "Deny",
          exact: true,
        }),
      );
      const decisions = [{ approvalId: "approval", approved: allowed }];
      if (allowed) {
        expect(approveWorkflowRunAction).toHaveBeenCalledWith({
          runId: "run",
          nodeId: "node",
          gateId: "gate",
          approved: true,
          toolDecisions: decisions,
        });
      } else {
        expect(respondToToolApproval).toHaveBeenCalledWith({
          assistantMessageId: "assistant",
          decisions,
        });
      }
      expect(toast.success).toHaveBeenCalledWith(
        allowed
          ? "Tool approval submitted — resuming run"
          : "Tool execution denied",
      );
    },
  );

  it.each(["Tool request failed", ""])(
    "reports failed tool decisions without removing the job (%j)",
    async (message) => {
      const user = userEvent.setup();
      vi.mocked(listJobs).mockResolvedValueOnce(
        result([
          job({
            approval: {
              kind: "chat-tool",
              assistantMessageId: "assistant",
              pendingApprovals,
            },
          }),
        ]),
      );
      vi.mocked(respondToToolApproval).mockResolvedValueOnce(failure(message));
      dashboard();
      await user.click(
        await screen.findByRole("button", { name: "Approve", exact: true }),
      );
      expect(toast.error).toHaveBeenCalledWith(
        message || "Failed to submit tool approval",
      );
      expect(screen.getByText("Editing a draft")).toBeInTheDocument();
    },
  );
});

describe("Job run card", () => {
  it.each([
    ["QUEUED", 1, "1ms", "Queued"],
    ["COMPLETED", 20_000, "20s", "Completed"],
    ["FAILED", 61_000, "1m 1s", "Failed"],
    ["CANCELLED", 120_000, "2m", "Cancelled"],
    ["RUNNING", -1, null, "Running"],
  ] as const)(
    "renders %s metadata and action availability",
    (status, durationMs, duration, label) => {
      const ended = status !== "RUNNING" && status !== "QUEUED";
      render(
        <JobRunCard
          job={job({
            status,
            durationMs,
            startedAt: null,
            errorMessage: status === "FAILED" ? "Processing failed" : undefined,
            subtitle: "Workspace A",
            url: "/jobs/item",
            entityDeleted: false,
          })}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText("• Workspace A")).toBeInTheDocument();
      expect(screen.getByText(/^queued /)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute(
        "href",
        "/jobs/item",
      );
      expect(
        screen.getByRole("link", { name: "Editing a draft" }),
      ).toHaveAttribute("href", "/jobs/item");
      expect(Boolean(screen.queryByRole("button", { name: "Cancel" }))).toBe(
        !ended,
      );
      if (duration)
        expect(screen.getByText(`• ${duration}`)).toBeInTheDocument();
      else expect(screen.queryByText("• -1ms")).not.toBeInTheDocument();
      if (status === "FAILED")
        expect(screen.getByText("Processing failed")).toBeInTheDocument();
    },
  );

  it("does not link to a deleted item and preserves its invalid stored timestamp as text", () => {
    render(
      <TooltipProvider>
        <JobRunCard
          job={job({
            startedAt: "invalid timestamp",
            url: "/jobs/item",
            entityDeleted: true,
          })}
          onCancel={vi.fn()}
        />
      </TooltipProvider>,
    );
    expect(screen.getByText("Deleted")).toBeInTheDocument();
    expect(screen.getByText("started invalid timestamp")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "Editing a draft" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    { ...review, gateId: undefined },
    { kind: "workflow-tool", runId: "run", nodeId: "node", pendingApprovals },
  ] satisfies JobApprovalInfo[])(
    "shows a pending gate rather than Completed on an otherwise completed job (%j)",
    (approval) => {
      render(
        <JobRunCard
          job={job({
            status: "COMPLETED",
            startedAt: null,
            queuedAt: "",
            approval,
          })}
          onCancel={vi.fn()}
          onApproveWorkflowReview={vi.fn()}
          onSubmitToolDecisions={vi.fn()}
        />,
      );
      expect(screen.queryByText("Completed")).not.toBeInTheDocument();
      expect(screen.queryByText(/^queued /)).not.toBeInTheDocument();
      expect(
        screen.getByText(
          approval.kind === "workflow-review"
            ? "Awaiting Review"
            : "Approval Required",
        ),
      ).toBeInTheDocument();
    },
  );

  it("submits mixed decisions independently of the allow-all and deny-all buttons", async () => {
    const user = userEvent.setup();
    const approval: JobApprovalInfo = {
      kind: "workflow-tool",
      runId: "run",
      nodeId: "node",
      nodeName: "Review",
      pendingApprovals: [
        {
          ...pendingApprovals[0],
          toolName: "manage_artifact",
          subagentName: "Analyst",
        },
        {
          ...pendingApprovals[0],
          approvalId: "approval-2",
          toolName: "search",
          args: { query: "draft" },
        },
      ],
    };
    const onSubmitToolDecisions = vi.fn();
    render(
      <JobRunCard
        job={job({ approval })}
        onCancel={vi.fn()}
        onApproveWorkflowReview={vi.fn()}
        onSubmitToolDecisions={onSubmitToolDecisions}
      />,
    );
    expect(screen.getByText("2 pending")).toBeInTheDocument();
    expect(screen.getByText("Analyst")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Deny" })[0]);
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(1, approval, true, [
      { approvalId: "approval", approved: false },
      { approvalId: "approval-2", approved: true },
    ]);
    await user.click(screen.getAllByRole("button", { name: "Allow" })[0]);
    await user.click(screen.getByRole("button", { name: "Submit" }));
    await user.click(screen.getByRole("button", { name: "Approve All" }));
    expect(onSubmitToolDecisions.mock.calls[2][2]).toEqual(
      onSubmitToolDecisions.mock.calls[1][2],
    );
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(onSubmitToolDecisions).toHaveBeenNthCalledWith(4, approval, false, [
      { approvalId: "approval", approved: false },
      { approvalId: "approval-2", approved: false },
    ]);
  });
});
