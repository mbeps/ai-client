import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeRenderUiNode } from "@/lib/workflows/execute-render-ui-node";

const {
  mockFindEnabledUiTemplate,
  mockTouchUiTemplatesLastUsed,
  mockPersistWorkflowArtifact,
  mockExpandTemplateSpec,
} = vi.hoisted(() => ({
  mockFindEnabledUiTemplate: vi.fn(),
  mockTouchUiTemplatesLastUsed: vi.fn(),
  mockPersistWorkflowArtifact: vi.fn(),
  mockExpandTemplateSpec: vi.fn(),
}));

vi.mock("@/lib/chat/resolve-ui-template", () => ({
  findEnabledUiTemplate: (...args: unknown[]) =>
    mockFindEnabledUiTemplate(...args),
  touchUiTemplatesLastUsed: (...args: unknown[]) =>
    mockTouchUiTemplatesLastUsed(...args),
}));

vi.mock("@/lib/workflows/persist-artifact", () => ({
  persistWorkflowArtifact: (...args: unknown[]) =>
    mockPersistWorkflowArtifact(...args),
}));

vi.mock("@/lib/generative-ui/template-utils", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/generative-ui/template-utils")
    >();
  return {
    ...actual,
    expandTemplateSpec: (...args: unknown[]) =>
      mockExpandTemplateSpec(...args),
  };
});

describe("executeRenderUiNode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTouchUiTemplatesLastUsed.mockResolvedValue(undefined);
  });

  it("fails cleanly when templateName is blank", async () => {
    const result = await executeRenderUiNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Dashboard",
      stepIndex: 1,
      userId: "user-1",
      data: {
        kind: "render_ui",
        variableName: "dashboard",
        templateName: "   ",
        stateBindings: [],
      },
      context: {},
      currentOutputAttachmentIds: [],
    });

    expect(result).toEqual({
      status: "failed",
      errorMessage: "Render UI node requires a template name.",
    });
    expect(mockFindEnabledUiTemplate).not.toHaveBeenCalled();
  });

  it("fails cleanly when template is missing or disabled", async () => {
    mockFindEnabledUiTemplate.mockResolvedValueOnce(null);

    const result = await executeRenderUiNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Dashboard",
      stepIndex: 1,
      userId: "user-1",
      data: {
        kind: "render_ui",
        variableName: "dashboard",
        templateName: "sales-summary",
        stateBindings: [],
      },
      context: {},
      currentOutputAttachmentIds: [],
    });

    expect(mockFindEnabledUiTemplate).toHaveBeenCalledWith(
      "user-1",
      "sales-summary",
    );
    expect(result).toEqual({
      status: "failed",
      errorMessage: 'UI template "sales-summary" is missing or disabled.',
    });
    expect(mockPersistWorkflowArtifact).not.toHaveBeenCalled();
  });

  it("fails cleanly when expandTemplateSpec rejects the template", async () => {
    mockFindEnabledUiTemplate.mockResolvedValueOnce({
      id: "tpl-1",
      name: "broken-tpl",
      description: "Broken",
      spec: "invalid",
      defaultState: {},
    });
    mockExpandTemplateSpec.mockReturnValueOnce({
      ok: false,
      error: "Invalid JSON spec",
    });

    const result = await executeRenderUiNode({
      runId: "run-1",
      nodeId: "node-1",
      nodeName: "Dashboard",
      stepIndex: 1,
      userId: "user-1",
      data: {
        kind: "render_ui",
        variableName: "dashboard",
        templateName: "broken-tpl",
        stateBindings: [],
      },
      context: {},
      currentOutputAttachmentIds: [],
    });

    expect(result).toEqual({
      status: "failed",
      errorMessage:
        'Failed to expand UI template "broken-tpl": Invalid JSON spec',
    });
    expect(mockTouchUiTemplatesLastUsed).not.toHaveBeenCalled();
    expect(mockPersistWorkflowArtifact).not.toHaveBeenCalled();
  });

  it("resolves typed state bindings, skips forbidden/empty/undefined keys, persists .ui.json, and touches lastUsedAt", async () => {
    const specObject = {
      root: "card",
      elements: { card: { type: "Card", props: { title: "Sales" } } },
      state: {
        total: 4200,
        rows: [{ name: "Widget", count: 3 }],
        active: true,
        parsedJson: [1, 2, 3],
      },
    };
    mockFindEnabledUiTemplate.mockResolvedValueOnce({
      id: "tpl-1",
      name: "sales-card",
      description: "Sales summary card",
      spec: JSON.stringify(specObject),
      defaultState: {
        total: 0,
        rows: [],
        active: false,
        parsedJson: [],
      },
    });
    mockExpandTemplateSpec.mockReturnValueOnce({
      ok: true,
      spec: specObject,
    });
    mockPersistWorkflowArtifact.mockResolvedValueOnce({
      outputAttachmentIds: ["att-ui-1"],
      attachmentRow: { id: "att-ui-1" },
    });

    const result = await executeRenderUiNode({
      runId: "run-1",
      nodeId: "node-ui",
      nodeName: "Sales View",
      stepIndex: 2,
      userId: "user-1",
      data: {
        kind: "render_ui",
        variableName: "salesUi",
        templateName: "  sales-card  ",
        title: "Q4 Sales Dashboard",
        stateBindings: [
          { key: "total", valueTemplate: "{{step1.total}}" },
          { key: "rows", valueTemplate: "{{step1.rows}}" },
          { key: "active", valueTemplate: "{{step1.active}}" },
          { key: "parsedJson", valueTemplate: "{{step1.jsonArr}}" },
          { key: "missing", valueTemplate: "{{step1.nope}}" },
          { key: "   ", valueTemplate: "{{step1.total}}" },
          { key: "__proto__", valueTemplate: "{{step1.total}}" },
        ],
      },
      context: {
        step1: {
          total: 4200,
          rows: [{ name: "Widget", count: 3 }],
          active: true,
          jsonArr: "[1, 2, 3]",
        },
      },
      currentOutputAttachmentIds: ["att-prev"],
    });

    expect(mockExpandTemplateSpec).toHaveBeenCalledWith(
      JSON.stringify(specObject),
      { total: 0, rows: [], active: false, parsedJson: [] },
      {
        total: 4200,
        rows: [{ name: "Widget", count: 3 }],
        active: true,
        parsedJson: [1, 2, 3],
      },
    );
    expect(mockTouchUiTemplatesLastUsed).toHaveBeenCalledWith("user-1", [
      "tpl-1",
    ]);
    expect(mockPersistWorkflowArtifact).toHaveBeenCalledWith(
      {
        kind: "artifact",
        artifact: {
          id: "run-1-node-ui-2",
          type: "ui",
          title: "Q4 Sales Dashboard",
          content: JSON.stringify(specObject),
        },
        stepIndex: 2,
      },
      "user-1",
      "run-1",
    );
    expect(result).toEqual({
      status: "completed",
      summary: 'Rendered UI template "sales-card"',
      artifact: {
        id: "run-1-node-ui-2",
        type: "ui",
        title: "Q4 Sales Dashboard",
        content: JSON.stringify(specObject),
      },
      outputAttachmentId: "att-ui-1",
      currentOutputAttachmentIds: ["att-prev", "att-ui-1"],
      state: specObject.state,
    });
  });

  it("handles null defaultState, missing title override, omitted spec.state, and failed artifact persistence", async () => {
    const specObject = {
      root: "card",
      elements: { card: { type: "Card", props: {} } },
    };
    mockFindEnabledUiTemplate.mockResolvedValueOnce({
      id: "tpl-2",
      name: "plain-card",
      description: "Plain",
      spec: JSON.stringify(specObject),
      defaultState: null,
    });
    mockExpandTemplateSpec.mockReturnValueOnce({
      ok: true,
      spec: specObject,
    });
    mockPersistWorkflowArtifact.mockResolvedValueOnce(null);

    const result = await executeRenderUiNode({
      runId: "run-1",
      nodeId: "node-2",
      nodeName: "",
      stepIndex: 0,
      userId: "user-1",
      data: {
        kind: "render_ui",
        variableName: "plainUi",
        templateName: "plain-card",
        title: "   ",
        stateBindings: [],
      },
      context: {},
      currentOutputAttachmentIds: ["att-existing"],
    });

    expect(mockExpandTemplateSpec).toHaveBeenCalledWith(
      JSON.stringify(specObject),
      {},
      {},
    );
    expect(result).toEqual({
      status: "completed",
      summary: 'Rendered UI template "plain-card"',
      artifact: {
        id: "run-1-node-2-0",
        type: "ui",
        title: "plain-card",
        content: JSON.stringify(specObject),
      },
      outputAttachmentId: undefined,
      currentOutputAttachmentIds: ["att-existing"],
      state: {},
    });
  });

  it("loads and touches UI templates under configOwnerId while persisting artifacts under acting userId", async () => {
    const specObject = {
      root: "card",
      elements: { card: { type: "Card", props: {} } },
      state: { ok: true },
    };
    mockFindEnabledUiTemplate.mockResolvedValueOnce({
      id: "tpl-owner",
      name: "owner-card",
      description: "Owner template",
      spec: JSON.stringify(specObject),
      defaultState: {},
    });
    mockExpandTemplateSpec.mockReturnValueOnce({
      ok: true,
      spec: specObject,
    });
    mockPersistWorkflowArtifact.mockResolvedValueOnce({
      outputAttachmentIds: ["att-actor"],
      attachmentRow: { id: "att-actor" },
    });

    const result = await executeRenderUiNode({
      runId: "run-shared",
      nodeId: "node-ui",
      nodeName: "Owner Card",
      stepIndex: 1,
      userId: "actor-user",
      configOwnerId: "owner-user",
      data: {
        kind: "render_ui",
        variableName: "ownerUi",
        templateName: "owner-card",
        stateBindings: [],
      },
      context: {},
      currentOutputAttachmentIds: [],
    });

    expect(result.status).toBe("completed");
    expect(mockFindEnabledUiTemplate).toHaveBeenCalledWith(
      "owner-user",
      "owner-card",
    );
    expect(mockTouchUiTemplatesLastUsed).toHaveBeenCalledWith("owner-user", [
      "tpl-owner",
    ]);
    expect(mockPersistWorkflowArtifact).toHaveBeenCalledWith(
      expect.anything(),
      "actor-user",
      "run-shared",
    );
  });
});
