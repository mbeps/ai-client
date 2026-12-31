import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { listWorkflowRuns } from "@/actions/workflow-runs/list-workflow-runs";
import { useWorkflowRuns } from "@/components/workflows/editor/use-workflow-runs";

vi.mock("@/actions/workflow-runs/list-workflow-runs", () => ({
  listWorkflowRuns: vi.fn(),
}));

const date = new Date("2026-12-16T15:00:00Z");
const completedRun = {
  id: "run-1",
  workflowId: "wf-1",
  userId: "user",
  status: "completed" as const,
  triggerType: "manual" as const,
  dryRun: false,
  currentNodeId: null,
  initialData: {},
  contextData: {},
  nodeStates: {},
  inputAttachmentIds: [],
  outputAttachmentIds: [],
  errorMessage: null,
  createdAt: date,
  updatedAt: date,
};

describe("useWorkflowRuns", () => {
  it("does not request history for an unsaved workflow, then loads it after saving", async () => {
    const pending =
      Promise.withResolvers<Awaited<ReturnType<typeof listWorkflowRuns>>>();
    vi.mocked(listWorkflowRuns)
      .mockClear()
      .mockReturnValueOnce(pending.promise);
    const onError = vi.fn();
    const { result, rerender } = renderHook(
      ({ isNew }) => useWorkflowRuns("wf-1", isNew, onError),
      {
        initialProps: { isNew: true },
      },
    );
    expect(listWorkflowRuns).not.toHaveBeenCalled();
    rerender({ isNew: false });
    expect(result.current.isLoadingRuns).toBe(true);
    await act(async () => pending.resolve({ ok: true, value: [completedRun] }));
    expect(listWorkflowRuns).toHaveBeenCalledExactlyOnceWith("wf-1");
    expect(result.current.runs).toEqual([completedRun]);
    expect(result.current.isLoadingRuns).toBe(false);
  });

  it("retains the newer workflow's results when an old query finishes later", async () => {
    const old =
      Promise.withResolvers<Awaited<ReturnType<typeof listWorkflowRuns>>>();
    vi.mocked(listWorkflowRuns)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({
        ok: true,
        value: [{ ...completedRun, id: "run-2", workflowId: "wf-2" }],
      });
    const onError = vi.fn();
    const { result, rerender } = renderHook(
      ({ id }) => useWorkflowRuns(id, false, onError),
      {
        initialProps: { id: "wf-1" },
      },
    );
    rerender({ id: "wf-2" });
    await waitFor(() => expect(result.current.runs[0]?.id).toBe("run-2"));
    await act(async () => old.resolve({ ok: true, value: [completedRun] }));
    expect(result.current.runs[0]?.workflowId).toBe("wf-2");
  });

  it.each([true, false])(
    "reports history failures (thrown=%s)",
    async (thrown) => {
      const error = {
        code: "INTERNAL" as const,
        message: "Unavailable",
        ref: "fixture",
      };
      if (thrown) vi.mocked(listWorkflowRuns).mockRejectedValueOnce(error);
      else
        vi.mocked(listWorkflowRuns).mockResolvedValueOnce({ ok: false, error });
      const onError = vi.fn();
      const { result } = renderHook(() =>
        useWorkflowRuns("wf-1", false, onError),
      );
      await waitFor(() => expect(result.current.isLoadingRuns).toBe(false));
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        error,
        "Failed to load workflow runs",
      );
      expect(result.current.runs).toEqual([]);
    },
  );
});
