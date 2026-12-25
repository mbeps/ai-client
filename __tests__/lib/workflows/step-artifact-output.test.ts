import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockUpdateReturning,
  mockUpdateWhere,
  mockUpdateSet,
  mockDbUpdate,
  mockPersistWorkflowArtifact,
  mockApplyDownloadFallbackIfMutated,
} = vi.hoisted(() => {
  const mockUpdateReturning = vi.fn().mockResolvedValue([{ id: "run-1" }]);
  const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }));
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
  const mockDbUpdate = vi.fn(() => ({ set: mockUpdateSet }));
  return {
    mockUpdateReturning,
    mockUpdateWhere,
    mockUpdateSet,
    mockDbUpdate,
    mockPersistWorkflowArtifact: vi.fn(),
    mockApplyDownloadFallbackIfMutated: vi.fn(),
  };
});

vi.mock("@/drizzle/db", () => ({
  db: {
    update: mockDbUpdate,
  },
}));

vi.mock("@/lib/workflows/persist-artifact", () => ({
  persistWorkflowArtifact: mockPersistWorkflowArtifact,
}));

vi.mock("@/lib/workflows/step-workbook-fallback", () => ({
  applyDownloadFallbackIfMutated: mockApplyDownloadFallbackIfMutated,
}));

import { InvalidArtifactFormatError } from "@/lib/error/invalid-artifact-format-error";
import { handleStepArtifactOutput } from "@/lib/workflows/step-artifact-output";
import type { HandleStepArtifactOutputParams } from "@/types/lib/workflows/step-artifact-output";

function makeBaseParams(
  overrides: Partial<HandleStepArtifactOutputParams> = {},
): HandleStepArtifactOutputParams {
  return {
    stepName: "Analyze",
    stepIndex: 0,
    userId: "user-1",
    runId: "run-1",
    stepArtifact: null,
    stepHasSpreadsheetMutations: false,
    activeWorkbookFilePath: "/tmp/book.xlsx",
    currentOutputAttachmentIds: ["att-0"],
    currentAttachmentRows: [],
    runMcpTools: {},
    runToolSourceMap: {},
    stepServerNames: new Set(),
    emit: vi.fn(),
    ...overrides,
  };
}

describe("handleStepArtifactOutput", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "run-1" }]);
    mockApplyDownloadFallbackIfMutated.mockResolvedValue(null);
  });

  it("returns success with unchanged state when no artifact and no mutations", async () => {
    const result = await handleStepArtifactOutput(makeBaseParams());
    expect(result).toEqual({
      success: true,
      stepArtifact: null,
      stepOutputAttachmentId: undefined,
      currentOutputAttachmentIds: ["att-0"],
      currentAttachmentRows: [],
      activeWorkbookFilePath: "/tmp/book.xlsx",
    });
  });

  it("persists valid explicit artifact and clears activeWorkbookFilePath", async () => {
    const artifact = { type: "spreadsheet", content: "{}" };
    mockPersistWorkflowArtifact.mockResolvedValue({
      attachmentRow: { id: "att-1", name: "report.xlsx" },
      outputAttachmentIds: ["att-1"],
    });

    const result = await handleStepArtifactOutput(
      makeBaseParams({ stepArtifact: artifact }),
    );

    expect(result).toEqual({
      success: true,
      stepArtifact: artifact,
      stepOutputAttachmentId: "att-1",
      currentOutputAttachmentIds: ["att-0", "att-1"],
      currentAttachmentRows: [{ id: "att-1", name: "report.xlsx" }],
      activeWorkbookFilePath: null,
    });
  });

  it("handles persistWorkflowArtifact returning null for valid artifact", async () => {
    const artifact = { type: "spreadsheet", content: "{}" };
    mockPersistWorkflowArtifact.mockResolvedValue(null);

    const result = await handleStepArtifactOutput(
      makeBaseParams({
        stepArtifact: artifact,
        currentAttachmentRows: [{ id: "att-0", name: "input.xlsx" } as any],
      }),
    );

    expect(result.success).toBe(true);
    expect(mockApplyDownloadFallbackIfMutated).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultFilename: "input.xlsx",
      }),
    );
  });

  it("fails closed and emits error when persistWorkflowArtifact throws InvalidArtifactFormatError", async () => {
    const emit = vi.fn();
    mockPersistWorkflowArtifact.mockRejectedValue(
      new InvalidArtifactFormatError("missing sheets"),
    );

    const result = await handleStepArtifactOutput(
      makeBaseParams({
        stepArtifact: { type: "spreadsheet", content: "bad" },
        emit,
      }),
    );

    expect(result.success).toBe(false);
    expect(mockDbUpdate).toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: expect.stringContaining("missing sheets"),
      }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("missing sheets"),
      }),
    );
  });

  it("rethrows unexpected errors from persistWorkflowArtifact", async () => {
    mockPersistWorkflowArtifact.mockRejectedValue(new Error("S3 down"));

    await expect(
      handleStepArtifactOutput(
        makeBaseParams({
          stepArtifact: { type: "spreadsheet", content: "{}" },
        }),
      ),
    ).rejects.toThrow("S3 down");
  });

  it("applies fallback result when spreadsheet mutated without explicit artifact", async () => {
    const fallbackArtifact = { id: "step-0-wb", type: "spreadsheet", content: "{}" };
    mockApplyDownloadFallbackIfMutated.mockResolvedValue({
      currentOutputIds: ["att-0", "att-2"],
      currentRows: [{ id: "att-2", name: "fallback.xlsx" }],
      stepOutputAttachmentId: "att-2",
      artifact: fallbackArtifact,
    });

    const result = await handleStepArtifactOutput(
      makeBaseParams({
        stepHasSpreadsheetMutations: true,
      }),
    );

    expect(result).toEqual({
      success: true,
      stepArtifact: fallbackArtifact,
      stepOutputAttachmentId: "att-2",
      currentOutputAttachmentIds: ["att-0", "att-2"],
      currentAttachmentRows: [{ id: "att-2", name: "fallback.xlsx" }],
      activeWorkbookFilePath: "/tmp/book.xlsx",
    });
  });

  it("fails closed when spreadsheet mutated and neither explicit nor fallback persistence succeeded", async () => {
    const emit = vi.fn();
    mockApplyDownloadFallbackIfMutated.mockResolvedValue(null);

    const result = await handleStepArtifactOutput(
      makeBaseParams({
        stepHasSpreadsheetMutations: true,
        emit,
      }),
    );

    expect(result.success).toBe(false);
    expect(mockDbUpdate).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith({
      type: "error",
      message: expect.stringContaining("changed workbook data"),
    });
  });

  it("routes nodeId, nodeStates, and updatedAt through failWorkflowRun and skips emit when run already failed", async () => {
    const emit = vi.fn();
    mockPersistWorkflowArtifact.mockRejectedValueOnce(
      new InvalidArtifactFormatError("bad sheet"),
    );

    const res1 = await handleStepArtifactOutput(
      makeBaseParams({
        nodeId: "node-1",
        stepArtifact: { type: "spreadsheet", content: "bad" },
        emit,
      }),
    );
    expect(res1.success).toBe(false);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        currentNodeId: "node-1",
        updatedAt: expect.any(Date),
        nodeStates: expect.anything(),
      }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        nodeId: "node-1",
        message: expect.stringContaining("bad sheet"),
      }),
    );

    emit.mockClear();
    mockUpdateReturning.mockResolvedValueOnce([]);
    const res2 = await handleStepArtifactOutput(
      makeBaseParams({
        nodeId: "node-1",
        stepHasSpreadsheetMutations: true,
        emit,
      }),
    );
    expect(res2.success).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not let a persisted ui artifact satisfy unpersisted spreadsheet mutations", async () => {
    const uiArtifact = { type: "ui", content: '{"root":"a"}' };
    mockPersistWorkflowArtifact.mockResolvedValueOnce({
      attachmentRow: { id: "att-ui", name: "step-1-output.ui.json" },
      outputAttachmentIds: ["att-ui"],
    });
    mockApplyDownloadFallbackIfMutated.mockResolvedValueOnce(null);

    const res = await handleStepArtifactOutput(
      makeBaseParams({
        nodeId: "node-1",
        stepArtifact: uiArtifact,
        stepHasSpreadsheetMutations: true,
        activeWorkbookFilePath: "/tmp/book.xlsx",
      }),
    );

    expect(mockApplyDownloadFallbackIfMutated).toHaveBeenCalledWith(
      expect.objectContaining({
        shouldTry: true,
        currentWorkbookPath: "/tmp/book.xlsx",
      }),
    );
    expect(res.success).toBe(false);
    expect(res.activeWorkbookFilePath).toBe("/tmp/book.xlsx");
  });

  it("accepts persistedAttachmentIds and hasPersistedSpreadsheet from wrapped MCP calls without invoking fallback", async () => {
    const res = await handleStepArtifactOutput(
      makeBaseParams({
        persistedAttachmentIds: ["att-0", "att-mcp-1"],
        hasPersistedSpreadsheet: true,
        stepHasSpreadsheetMutations: true,
      }),
    );

    expect(res).toEqual({
      success: true,
      stepArtifact: null,
      stepOutputAttachmentId: "att-mcp-1",
      currentOutputAttachmentIds: ["att-0", "att-mcp-1"],
      currentAttachmentRows: [],
      activeWorkbookFilePath: "/tmp/book.xlsx",
    });
    expect(mockApplyDownloadFallbackIfMutated).toHaveBeenCalledWith(
      expect.objectContaining({ shouldTry: false }),
    );
  });
});
