import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ROUTES } from "@/config/routes";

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
    const file = new File(["hello"], "input.csv", { type: "text/csv" });
    mockUploadWorkflowRunFiles.mockResolvedValue({
      ok: true,
      value: ["att-1", "att-2"],
    });
    mockCreateWorkflowRun.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Create failed" },
    });
    mockCleanupUnclaimedWorkflowInputs.mockRejectedValueOnce(new Error("Cleanup unavailable"));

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
    mockCleanupUnclaimedWorkflowInputs.mockRejectedValueOnce(new Error("Cleanup unavailable"));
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

  it.each([
    ["{", "Invalid JSON trigger payload"],
    ["null", "Trigger payload must be a JSON object"],
    ["42", "Trigger payload must be a JSON object"],
    ["[]", "Trigger payload must be a JSON object"],
  ])("rejects invalid trigger input %j before uploading files", async (value, message) => {
    const { result } = renderHook(() => useWorkflowRunDialog({
      workflowId: "wf-1", requiresFileUpload: false, handleApiError: vi.fn(),
    }));
    act(() => result.current.setInitialInputJson(value));
    await act(() => result.current.handleStartRun());
    expect(mockToastError).toHaveBeenCalledWith(message);
    expect(mockUploadWorkflowRunFiles).not.toHaveBeenCalled();
  });

  it("requires a file when requested and reports upload failure without creating a run", async () => {
    const error = { code: ERROR_CODE.INTERNAL, message: "File unavailable" };
    mockUploadWorkflowRunFiles.mockResolvedValueOnce({ ok: false, error });
    const handleApiError = vi.fn();
    const { result } = renderHook(() => useWorkflowRunDialog({
      workflowId: "wf-1", requiresFileUpload: true, handleApiError,
    }));
    await act(() => result.current.handleStartRun());
    expect(mockToastError).toHaveBeenCalledWith("Please select at least one input file");
    act(() => result.current.setRunFiles([new File(["file"], "input.txt")]));
    await act(() => result.current.handleStartRun());
    expect(handleApiError).toHaveBeenCalledExactlyOnceWith(error, "Failed to upload files");
    expect(mockCreateWorkflowRun).not.toHaveBeenCalled();
    expect(result.current.isStartingRun).toBe(false);
  });

  it("starts a dry run, clears the draft, and routes to the created run", async () => {
    const file = new File(["file"], "input.txt");
    mockUploadWorkflowRunFiles.mockResolvedValueOnce({ ok: true, value: ["file-1"] });
    mockCreateWorkflowRun.mockResolvedValueOnce({ ok: true, value: { id: "run-1" } });
    const { result } = renderHook(() => useWorkflowRunDialog({
      workflowId: "wf-1", requiresFileUpload: false, handleApiError: vi.fn(),
    }));
    act(() => {
      result.current.setRunDialogOpen(true);
      result.current.setRunFiles([file]);
      result.current.setInitialInputJson('{"order":12}');
      result.current.setDryRun(true);
    });
    await act(() => result.current.handleStartRun());
    expect(mockUploadWorkflowRunFiles).toHaveBeenCalledWith([file]);
    expect(mockCreateWorkflowRun).toHaveBeenCalledExactlyOnceWith({
      workflowId: "wf-1", dryRun: true, initialData: { order: 12 }, inputAttachmentIds: ["file-1"],
    });
    expect(result.current).toMatchObject({ runDialogOpen: false, runFiles: [], initialInputJson: "", isStartingRun: false });
    expect(mockPush).toHaveBeenCalledWith(ROUTES.WORKFLOWS.AUTOMATIONS.runs("wf-1", "run-1"));
    expect(mockCleanupUnclaimedWorkflowInputs).not.toHaveBeenCalled();
  });

  it.each([true, false])("does not clean up nonexistent attachments after failure (thrown=%s)", async (thrown) => {
    mockUploadWorkflowRunFiles.mockResolvedValueOnce({ ok: true, value: [] });
    const reason = new Error("Run failed");
    if (thrown) mockCreateWorkflowRun.mockRejectedValueOnce(reason);
    else mockCreateWorkflowRun.mockResolvedValueOnce({ ok: false, error: reason });
    const handleApiError = vi.fn();
    const { result } = renderHook(() => useWorkflowRunDialog({
      workflowId: "wf-1", requiresFileUpload: false, handleApiError,
    }));
    await act(() => result.current.handleStartRun());
    expect(handleApiError).toHaveBeenCalledExactlyOnceWith(reason, "Failed to start workflow run");
    expect(mockCleanupUnclaimedWorkflowInputs).not.toHaveBeenCalled();
  });
});
