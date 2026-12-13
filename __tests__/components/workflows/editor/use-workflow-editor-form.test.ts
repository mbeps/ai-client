import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockGetWorkflow = vi.hoisted(() => vi.fn());
const mockNotFound = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
}));

vi.mock("@/actions/workflows/get-workflow", () => ({
  getWorkflow: mockGetWorkflow,
}));
vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({ normalizedKnowledgebases: [] }),
}));
vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: vi.fn(),
}));

import { useWorkflowEditorForm } from "@/components/workflows/editor/use-workflow-editor-form";

describe("useWorkflowEditorForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets isNotFound state when getWorkflow returns NOT_FOUND", async () => {
    const handleApiError = vi.fn();
    mockGetWorkflow.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Missing" },
    });

    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "wf-missing",
        isNew: false,
        handleApiError,
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isNotFound).toBe(true);
    expect(mockNotFound).toHaveBeenCalledTimes(1);
    expect(handleApiError).not.toHaveBeenCalled();
  });

  it("calls handleApiError without setting isNotFound on non-NOT_FOUND errors", async () => {
    const handleApiError = vi.fn();
    mockGetWorkflow.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Server down" },
    });

    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "wf-err",
        isNew: false,
        handleApiError,
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isNotFound).toBe(false);
    expect(handleApiError).toHaveBeenCalledWith(
      { code: ERROR_CODE.INTERNAL, message: "Server down" },
      "Failed to load workflow",
    );
  });

  it("also handles unexpected rejection via handleApiError", async () => {
    const handleApiError = vi.fn();
    const boom = new Error("Network failure");
    mockGetWorkflow.mockRejectedValueOnce(boom);

    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "wf-reject",
        isNew: false,
        handleApiError,
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {});
    expect(result.current.isNotFound).toBe(false);
    expect(handleApiError).toHaveBeenCalledWith(boom, "Failed to load workflow");
  });

  it("generates unique UUIDs for initial nodes and edges when isNew is true", () => {
    const handleApiError = vi.fn();
    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "new",
        isNew: true,
        handleApiError,
      }),
    );

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(result.current.nodes).toHaveLength(2);
    expect(result.current.edges).toHaveLength(1);
    expect(result.current.nodes[0].id).toMatch(uuidRegex);
    expect(result.current.nodes[1].id).toMatch(uuidRegex);
    expect(result.current.nodes[0].id).not.toBe(result.current.nodes[1].id);
    expect(result.current.edges[0].id).toMatch(uuidRegex);
    expect(result.current.edges[0].sourceNodeId).toBe(result.current.nodes[0].id);
    expect(result.current.edges[0].targetNodeId).toBe(result.current.nodes[1].id);
  });

  it("toggles internal and MCP tools using canonical :tool: format", () => {
    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "new",
        isNew: true,
        handleApiError: vi.fn(),
      }),
    );

    act(() => {
      result.current.handleToggleTool("internal", "manage_artifact");
      result.current.handleToggleTool("srv-1", "read_file");
    });

    expect(Array.from(result.current.tools)).toEqual([
      "internal:tool:manage_artifact",
      "srv-1:tool:read_file",
    ]);

    act(() => {
      result.current.handleToggleTool("internal", "manage_artifact");
    });

    expect(Array.from(result.current.tools)).toEqual(["srv-1:tool:read_file"]);
  });

  it("bulk selects/deselects tools and toggles subagents", () => {
    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "new",
        isNew: true,
        handleApiError: vi.fn(),
      }),
    );

    act(() => {
      result.current.handleBulkSelectTools("srv-1", ["a", "b"], true);
    });
    expect(Array.from(result.current.tools)).toEqual([
      "srv-1:tool:a",
      "srv-1:tool:b",
    ]);

    act(() => {
      result.current.handleBulkSelectTools("srv-1", ["a"], false);
    });
    expect(Array.from(result.current.tools)).toEqual(["srv-1:tool:b"]);

    act(() => {
      result.current.handleToggleSubagent("ag-1");
      result.current.handleToggleSubagent("ag-2");
    });
    expect(result.current.subagentIds).toEqual(["ag-1", "ag-2"]);

    act(() => {
      result.current.handleToggleSubagent("ag-1");
    });
    expect(result.current.subagentIds).toEqual(["ag-2"]);
  });

  it("hydrates workflow state when getWorkflow succeeds", async () => {
    mockGetWorkflow.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "wf-1",
        name: "My Workflow",
        description: "Desc",
        globalContext: "Ctx",
        modelId: "gpt-4o",
        reasoningEffort: "medium",
        tools: ["internal:tool:manage_artifact"],
        skillMode: "dynamic",
        skillIds: ["sk-1"],
        knowledgeBaseIds: ["kb-1"],
        subagentIds: ["ag-1"],
        requiresFileUpload: true,
        canvasConfig: { autoLayout: true, zoom: 1 },
        approvalConfig: { requireFinalReview: false },
        webhookSecret: "sec",
        nodes: [],
        edges: [],
      },
    });

    const { result } = renderHook(() =>
      useWorkflowEditorForm({
        id: "wf-1",
        isNew: false,
        handleApiError: vi.fn(),
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.name).toBe("My Workflow");
    expect(result.current.tools.has("internal:tool:manage_artifact")).toBe(true);
    expect(result.current.subagentIds).toEqual(["ag-1"]);
  });
});
