import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockCleanupUnclaimedWorkflowInputs = vi.hoisted(() => vi.fn());
const mockCreateWorkflowRun = vi.hoisted(() => vi.fn());
const mockUploadWorkflowRunFiles = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());

vi.mock("@/actions/workflow-runs/cleanup-unclaimed-workflow-inputs", () => ({
  cleanupUnclaimedWorkflowInputs: mockCleanupUnclaimedWorkflowInputs,
}));
vi.mock("@/actions/workflow-runs/create-workflow-run", () => ({
  createWorkflowRun: mockCreateWorkflowRun,
}));
vi.mock("@/components/workflows/editor/workflow-editor-helpers", () => ({
  uploadWorkflowRunFiles: mockUploadWorkflowRunFiles,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: mockToastSuccess },
}));

import { useWorkflowRunDialog } from "@/components/workflows/editor/use-workflow-run-dialog";

describe("useWorkflowRunDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCleanupUnclaimedWorkflowInputs.mockResolvedValue({ ok: true, value: { deletedIds: [] } });
  });

  it("cleans up uploaded input attachments when createWorkflowRun fails or throws", async () => {
    const handleApiError = vi.fn();
    mockCleanupUnclaimedWorkflowInputs.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Cleanup failed", ref: "abcd1234" },
    });
    const file = new File(["hello"], "input.csv", { type: "text/csv" });
    mockUploadWorkflowRunFiles.mockResolvedValue({
      ok: true,
      value: ["att-1", "att-2"],
    });
    mockCreateWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Create failed" },
    });

    const { result } = renderHook(() =>
      useWorkflowRunDialog({
        workflowId: "wf-1",
        requiresFileUpload: true,
        handleApiError,
      }),
    );

    act(() => {
      result.current.setRunFiles([file]);
    });

    await act(async () => {
      await result.current.handleStartRun();
    });

    await waitFor(() =>
      expect(mockCleanupUnclaimedWorkflowInputs).toHaveBeenCalledWith([
        "att-1",
        "att-2",
      ]),
    );
    expect(handleApiError).toHaveBeenCalledWith(
      { code: ERROR_CODE.INTERNAL, message: "Create failed" },
      "Failed to start workflow run",
    );

    mockCleanupUnclaimedWorkflowInputs.mockClear();
    mockCleanupUnclaimedWorkflowInputs.mockRejectedValueOnce(new Error("Cleanup transport failed"));
    mockCreateWorkflowRun.mockRejectedValueOnce(new Error("Network error"));

    await act(async () => {
      await result.current.handleStartRun();
    });

    await waitFor(() =>
      expect(mockCleanupUnclaimedWorkflowInputs).toHaveBeenCalledWith([
        "att-1",
        "att-2",
      ]),
    );
  });
});
