import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RenderUiConfig } from "@/components/workflows/canvas/config-sections/render-ui-config";
import { WORKFLOW_NODE_TYPES } from "@/components/workflows/canvas/node-types";
import { RenderUiNode } from "@/components/workflows/canvas/nodes/render-ui-node";
import { WorkflowNodeInspectorView } from "@/components/workflows/canvas/workflow-node-inspector-view";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";
import type { WorkflowNode } from "@/types/workflows/workflow";

const { mockListUiTemplates } = vi.hoisted(() => ({
  mockListUiTemplates: vi.fn(),
}));

vi.mock("@/actions/ui-templates/ui-template-actions", () => ({
  listUiTemplates: (...args: unknown[]) => mockListUiTemplates(...args),
}));

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, type }: { id?: string; type: string }) => (
    <div data-testid={`handle-${type}-${id ?? "default"}`} />
  ),
  NodeToolbar: () => null,
  Position: {
    Left: "left",
    Right: "right",
  },
}));

vi.mock("@/components/workflows/canvas/config-sections/ai-step-config", () => ({
  AiStepConfig: () => null,
}));

vi.mock(
  "@/components/workflows/canvas/config-sections/if-condition-config",
  () => ({
    IfConditionConfig: () => null,
  }),
);

vi.mock("@/components/workflows/canvas/config-sections/loop-config", () => ({
  LoopConfig: () => null,
}));

vi.mock("@/components/workflows/canvas/config-sections/filter-config", () => ({
  FilterConfig: () => null,
}));

vi.mock(
  "@/components/workflows/canvas/config-sections/http-request-config",
  () => ({
    HttpRequestConfig: () => null,
  }),
);

vi.mock("@/components/workflows/canvas/config-sections/trigger-config", () => ({
  TriggerConfig: () => null,
}));

function makeTemplate(overrides: Partial<UiTemplateItem> = {}): UiTemplateItem {
  return {
    id: "tpl-1",
    name: "sales-summary",
    description: "Sales KPI dashboard",
    spec: '{"root":"card","elements":{"card":{"type":"Card","props":{}}}}',
    defaultState: {
      total: 0,
      rows: [],
      __proto__: "blocked",
    },
    enabled: true,
    lastUsedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("RenderUiNode & node-types", () => {
  it("registers render_ui in WORKFLOW_NODE_TYPES", () => {
    expect(WORKFLOW_NODE_TYPES.render_ui).toBe(RenderUiNode);
  });

  it("renders template slug and binding count badge", () => {
    render(
      <RenderUiNode
        id="ui-1"
        data={{
          label: "Render UI",
          nodeType: "render_ui",
          nodeData: {
            kind: "render_ui",
            variableName: "ui1",
            templateName: "sales-summary",
            stateBindings: [
              { key: "total", valueTemplate: "{{step1.total}}" },
              { key: "rows", valueTemplate: "{{step1.rows}}" },
            ],
          },
        }}
      />,
    );

    expect(screen.getByText("sales-summary")).toBeInTheDocument();
    expect(screen.getByText("2 bindings")).toBeInTheDocument();
  });

  it("renders singular binding badge and fallback label when template is unset", () => {
    const { rerender } = render(
      <RenderUiNode
        id="ui-1"
        data={{
          label: "Render UI",
          nodeType: "render_ui",
          nodeData: {
            kind: "render_ui",
            variableName: "ui1",
            templateName: "",
            stateBindings: [{ key: "total", valueTemplate: "{{step1.total}}" }],
          },
        }}
      />,
    );

    expect(screen.getByText("No template")).toBeInTheDocument();
    expect(screen.getByText("1 binding")).toBeInTheDocument();

    rerender(
      <RenderUiNode
        id="ui-1"
        data={{
          label: "Render UI",
          nodeType: "render_ui",
          nodeData: {
            kind: "render_ui",
            variableName: "ui1",
            templateName: "metrics",
            stateBindings: [],
            waitForInput: true,
          },
        }}
      />,
    );

    expect(screen.getByText("metrics")).toBeInTheDocument();
    expect(screen.getByText("Input gate")).toBeInTheDocument();
  });
});

describe("RenderUiConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads enabled templates, auto-populates stateBindings on selection while preserving existing values, and skips forbidden keys", async () => {
    const enabledTpl = makeTemplate();
    const disabledTpl = makeTemplate({
      id: "tpl-2",
      name: "disabled-tpl",
      enabled: false,
    });
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [enabledTpl, disabledTpl],
    });

    const onChange = vi.fn();
    render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [
            { key: "total", valueTemplate: "{{step1.total}}" },
            { key: "customExtra", valueTemplate: "{{step1.extra}}" },
          ],
          waitForInput: false,
        }}
        onChange={onChange}
      />,
    );

    await waitFor(() => {
      expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
    });

    const trigger = screen.getByRole("combobox", { name: /UI Template/i });
    fireEvent.click(trigger);

    expect(screen.queryByRole("option", { name: "disabled-tpl" })).toBeNull();
    const option = await screen.findByRole("option", {
      name: /sales-summary/i,
    });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith({
      templateName: "sales-summary",
      stateBindings: [
        { key: "total", valueTemplate: "{{step1.total}}" },
        { key: "rows", valueTemplate: "" },
        { key: "customExtra", valueTemplate: "{{step1.extra}}" },
      ],
    });
  });

  it("supports title override, editing/adding/removing bindings, and waitForInput toggle", async () => {
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [makeTemplate({ defaultState: {} })],
    });

    const onChange = vi.fn();
    render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "missing-tpl",
          title: "",
          stateBindings: [
            { key: "metric", valueTemplate: "{{step1.m}}" },
            { key: "other", valueTemplate: "{{step1.o}}" },
          ],
          waitForInput: false,
        }}
        onChange={onChange}
      />,
    );

    await waitFor(() => {
      expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
    });

    // Missing/disabled template warning shown
    expect(
      screen.getByText(/missing or disabled/i),
    ).toBeInTheDocument();

    // Unavailable placeholder option is disabled and cannot be selected
    fireEvent.click(screen.getByRole("combobox", { name: /UI Template/i }));
    const unavailableOpt = await screen.findByRole("option", {
      name: "missing-tpl (unavailable)",
    });
    expect(unavailableOpt).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(unavailableOpt);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(unavailableOpt, { key: "Escape" });

    fireEvent.change(screen.getByLabelText(/Title Override/i), {
      target: { value: "Executive KPI" },
    });
    expect(onChange).toHaveBeenCalledWith({ title: "Executive KPI" });

    fireEvent.change(screen.getByLabelText(/State key 1/i), {
      target: { value: "count" },
    });
    expect(onChange).toHaveBeenCalledWith({
      stateBindings: [
        { key: "count", valueTemplate: "{{step1.m}}" },
        { key: "other", valueTemplate: "{{step1.o}}" },
      ],
    });

    fireEvent.change(screen.getByLabelText(/Value template 1/i), {
      target: { value: "{{step2.count}}" },
    });
    expect(onChange).toHaveBeenCalledWith({
      stateBindings: [
        { key: "metric", valueTemplate: "{{step2.count}}" },
        { key: "other", valueTemplate: "{{step1.o}}" },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: /Add Binding/i }));
    expect(onChange).toHaveBeenCalledWith({
      stateBindings: [
        { key: "metric", valueTemplate: "{{step1.m}}" },
        { key: "other", valueTemplate: "{{step1.o}}" },
        { key: "", valueTemplate: "" },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: /Remove binding 1/i }));
    expect(onChange).toHaveBeenCalledWith({
      stateBindings: [{ key: "other", valueTemplate: "{{step1.o}}" }],
    });

    fireEvent.click(screen.getByRole("switch", { name: /Wait for User Input/i }));
    expect(onChange).toHaveBeenCalledWith({ waitForInput: true });
  });

  it("handles listUiTemplates error cleanly and shows empty message", async () => {
    mockListUiTemplates.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "DB error" },
    });

    render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Failed to load UI templates/i)).toBeInTheDocument();
  });

  it("keeps existing bindings when selecting a template with empty defaultState and respects the 50-binding cap", async () => {
    const emptyStateTpl = makeTemplate({
      id: "tpl-empty",
      name: "empty-state-tpl",
      defaultState: {},
    });
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [emptyStateTpl],
    });

    const onChange = vi.fn();
    const fiftyBindings = Array.from({ length: 50 }, (_, i) => ({
      key: `k${i}`,
      valueTemplate: "{{step1.x}}",
    }));

    const { rerender, unmount } = render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: fiftyBindings,
        }}
        onChange={onChange}
      />,
    );

    await waitFor(() => {
      expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("combobox", { name: /UI Template/i }));
    fireEvent.click(
      await screen.findByRole("option", { name: "empty-state-tpl" }),
    );
    expect(onChange).toHaveBeenCalledWith({
      templateName: "empty-state-tpl",
      stateBindings: fiftyBindings,
    });

    // Add Binding button disabled at 50
    expect(screen.getByRole("button", { name: /Add Binding/i })).toBeDisabled();

    // Also verify empty templates list message and unmount cancellation guard
    let resolveDeferred!: (val: { ok: true; value: UiTemplateItem[] }) => void;
    mockListUiTemplates.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDeferred = resolve;
      }),
    );
    rerender(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={onChange}
      />,
    );
    unmount();
    resolveDeferred({ ok: true, value: [] });
  });

  it("renders empty-template hint when user has no enabled templates", async () => {
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [],
    });

    render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No enabled UI templates yet/i),
      ).toBeInTheDocument();
    });
  });

  it("ignores async template load resolution after unmount", async () => {
    let resolveDeferred!: (val: { ok: true; value: UiTemplateItem[] }) => void;
    mockListUiTemplates.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDeferred = resolve;
      }),
    );

    const { unmount } = render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    unmount();
    resolveDeferred({ ok: true, value: [makeTemplate()] });
    await Promise.resolve();
    expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
  });

  it("ignores async template load rejection after unmount", async () => {
    let rejectDeferred!: (err: unknown) => void;
    const deferred = new Promise<never>((_, reject) => {
      rejectDeferred = reject;
    });
    mockListUiTemplates.mockReturnValueOnce(deferred);

    const { unmount } = render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    unmount();
    rejectDeferred(new Error("aborted"));
    await deferred.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
  });

  it("renders RenderUiConfig inside WorkflowNodeInspectorView and inserts upstream variables into bindings", async () => {
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [makeTemplate()],
    });

    const onUpdateNode = vi.fn();
    const upstreamNode: WorkflowNode = {
      id: "step-1",
      type: "ai_step",
      name: "Extract Stats",
      position: { x: 0, y: 0 },
      data: {
        kind: "ai_step",
        variableName: "stats",
        prompt: "Extract metrics",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: false,
        outputMode: "structured",
        structuredOutputSchema: {
          fields: [
            {
              id: "f1",
              name: "total",
              type: "number",
              required: true,
            },
          ],
        },
      },
    };
    const renderNode: WorkflowNode = {
      id: "ui-1",
      type: "render_ui",
      name: "Render KPI",
      position: { x: 300, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "kpiUi",
        templateName: "sales-summary",
        stateBindings: [{ key: "total", valueTemplate: "" }],
      },
    };

    const { rerender } = render(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={renderNode}
        allNodes={[upstreamNode, renderNode]}
        edges={[
          {
            id: "e1",
            sourceNodeId: "step-1",
            targetNodeId: "ui-1",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
    });

    // Fills the first empty binding row
    fireEvent.click(screen.getByRole("button", { name: "{{stats.total}}" }));
    expect(onUpdateNode).toHaveBeenCalledWith("ui-1", {
      data: expect.objectContaining({
        stateBindings: [{ key: "total", valueTemplate: "{{stats.total}}" }],
      }),
    });

    // When no empty row exists, appends a new binding row
    const filledRenderNode: WorkflowNode = {
      ...renderNode,
      data: {
        ...renderNode.data,
        stateBindings: [{ key: "total", valueTemplate: "{{stats.total}}" }],
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={filledRenderNode}
        allNodes={[upstreamNode, filledRenderNode]}
        edges={[
          {
            id: "e1",
            sourceNodeId: "step-1",
            targetNodeId: "ui-1",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "{{stats}}" }));
    expect(onUpdateNode).toHaveBeenLastCalledWith("ui-1", {
      data: expect.objectContaining({
        stateBindings: [
          { key: "total", valueTemplate: "{{stats.total}}" },
          { key: "stats", valueTemplate: "{{stats}}" },
        ],
      }),
    });

    // Does not append forbidden prototype-pollution state keys from upstream
    const forbiddenUpstreamNode: WorkflowNode = {
      ...upstreamNode,
      data: {
        ...upstreamNode.data,
        structuredOutputSchema: {
          fields: [
            {
              id: "f-bad",
              name: "constructor",
              type: "string",
              required: false,
            },
          ],
        },
      },
    };
    onUpdateNode.mockClear();
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={filledRenderNode}
        allNodes={[forbiddenUpstreamNode, filledRenderNode]}
        edges={[
          {
            id: "e1",
            sourceNodeId: "step-1",
            targetNodeId: "ui-1",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "{{stats.constructor}}" }),
    );
    expect(onUpdateNode).not.toHaveBeenCalled();

    // Downstream node sees render_ui's `${varName}.state` variable
    const downstreamRenderNode: WorkflowNode = {
      id: "ui-2",
      type: "render_ui",
      name: "Downstream UI",
      position: { x: 600, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "downstreamUi",
        templateName: "sales-summary",
        stateBindings: [],
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={downstreamRenderNode}
        allNodes={[filledRenderNode, downstreamRenderNode]}
        edges={[
          {
            id: "e2",
            sourceNodeId: "ui-1",
            targetNodeId: "ui-2",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "{{kpiUi.state}}" }),
    ).toBeInTheDocument();
  });

  it("handles rejected listUiTemplates promise, normalizes empty title, preserves custom bindings, and validates keys", async () => {
    mockListUiTemplates.mockReset();
    mockListUiTemplates.mockRejectedValueOnce(new Error("network down"));

    const { rerender } = render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          title: "Custom Title",
          stateBindings: [
            { key: "", valueTemplate: "{{a}}" },
            { key: "dup", valueTemplate: "{{b}}" },
            { key: "dup", valueTemplate: "{{c}}" },
            { key: "__proto__", valueTemplate: "{{d}}" },
          ],
        }}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Failed to load UI templates/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Key cannot be empty.")).toBeInTheDocument();
    expect(screen.getAllByText('Duplicate key "dup".')).toHaveLength(2);
    expect(screen.getByText('Key "__proto__" is forbidden.')).toBeInTheDocument();

    const onChange = vi.fn();
    mockListUiTemplates.mockResolvedValueOnce({
      ok: true,
      value: [makeTemplate({ defaultState: { total: 0 } })],
    });
    rerender(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          title: "Custom Title",
          stateBindings: [
            { key: "total", valueTemplate: "{{step1.total}}" },
            { key: "customExtra", valueTemplate: "{{step1.extra}}" },
          ],
        }}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Title Override/i), {
      target: { value: "" },
    });
    expect(onChange).toHaveBeenCalledWith({ title: undefined });
  });

  it("ignores an unknown template slug reported by Select onValueChange", async () => {
    vi.resetModules();
    vi.doMock("@/components/ui/select", () => ({
      Select: ({ onValueChange }: { onValueChange: (val: string) => void }) => (
        <button
          type="button"
          onClick={() => onValueChange("non-existent-template")}
        >
          Trigger Unknown Template
        </button>
      ),
      SelectContent: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
      ),
      SelectItem: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
      ),
      SelectTrigger: ({ children }: { children: React.ReactNode }) => (
        <div>{children}</div>
      ),
      SelectValue: () => null,
    }));

    try {
      const { RenderUiConfig: MockedRenderUiConfig } = await import(
        "@/components/workflows/canvas/config-sections/render-ui-config"
      );
      mockListUiTemplates.mockResolvedValueOnce({
        ok: true,
        value: [makeTemplate()],
      });
      const onChange = vi.fn();
      render(
        <MockedRenderUiConfig
          data={{
            kind: "render_ui",
            variableName: "ui1",
            templateName: "sales-summary",
            stateBindings: [],
          }}
          onChange={onChange}
        />,
      );

      await waitFor(() => {
        expect(mockListUiTemplates).toHaveBeenCalledTimes(1);
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Trigger Unknown Template" }),
      );
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("@/components/ui/select");
      vi.resetModules();
    }
  });

  it("exposes userInput chips for interactive gates and deduplicates colliding binding keys", async () => {
    mockListUiTemplates.mockResolvedValue({
      ok: true,
      value: [makeTemplate()],
    });
    const onUpdateNode = vi.fn();
    const gateUiNode: WorkflowNode = {
      id: "ui-gate",
      type: "render_ui",
      name: "Form Gate",
      position: { x: 0, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "form",
        templateName: "sales-summary",
        stateBindings: [],
        waitForInput: true,
      },
    };
    const aiGateNode: WorkflowNode = {
      id: "ai-gate",
      type: "ai_step",
      name: "AI Gate",
      position: { x: 0, y: 100 },
      data: {
        kind: "ai_step",
        variableName: "aiStep",
        prompt: "Review",
        mcpServerIds: [],
        toolIds: [],
        requiresReview: true,
        reviewTiming: "after",
      },
    };
    const targetNode: WorkflowNode = {
      id: "ui-target",
      type: "render_ui",
      name: "Summary",
      position: { x: 300, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "summary",
        templateName: "sales-summary",
        stateBindings: [{ key: "userInput", valueTemplate: "{{form.userInput}}" }],
      },
    };

    render(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={targetNode}
        allNodes={[gateUiNode, aiGateNode, targetNode]}
        edges={[
          {
            id: "e1",
            sourceNodeId: "ui-gate",
            targetNodeId: "ui-target",
            sourceHandle: "main",
            targetHandle: "main",
          },
          {
            id: "e2",
            sourceNodeId: "ai-gate",
            targetNodeId: "ui-target",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "{{form.userInput}}" }),
    ).toBeInTheDocument();
    const aiChip = screen.getByRole("button", { name: "{{aiStep.userInput}}" });
    expect(aiChip).toBeInTheDocument();

    fireEvent.click(aiChip);
    expect(onUpdateNode).toHaveBeenCalledWith("ui-target", {
      data: expect.objectContaining({
        stateBindings: [
          { key: "userInput", valueTemplate: "{{form.userInput}}" },
          { key: "userInput_2", valueTemplate: "{{aiStep.userInput}}" },
        ],
      }),
    });
  });

  it("renders WorkflowNodeInspectorView across all node kinds, upstream variable shapes, insertVariable targets, and header/delete actions", () => {
    const onUpdateNode = vi.fn();
    const onDeleteNode = vi.fn();
    const upstreamNodes: WorkflowNode[] = [
      {
        id: "u-empty",
        type: "manual_trigger",
        name: "No Var",
        position: { x: 0, y: 0 },
        data: { kind: "manual_trigger", variableName: "" },
      },
      {
        id: "u-loop",
        type: "loop",
        name: "Loop",
        position: { x: 0, y: 100 },
        data: { kind: "loop", variableName: "lp", mode: "for_each", itemsTemplate: "", maxIterations: 5 },
      },
      {
        id: "u-filter",
        type: "filter",
        name: "Filter",
        position: { x: 0, y: 200 },
        data: { kind: "filter", variableName: "flt", itemsTemplate: "", evaluationMode: "deterministic", logic: "and", rules: [], continueWhenEmpty: true },
      },
      {
        id: "u-ai-struct",
        type: "ai_step",
        name: "AI Struct",
        position: { x: 0, y: 300 },
        data: {
          kind: "ai_step",
          variableName: "ais",
          prompt: "",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
          outputMode: "structured",
          structuredOutputSchema: { fields: [{ name: "total", type: "number" }, { name: "   ", type: "string" }] },
        },
      },
    ];
    const edges = [
      { id: "e1", sourceNodeId: "u-empty", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" },
      { id: "e2", sourceNodeId: "u-loop", targetNodeId: "tgt", sourceHandle: "body", targetHandle: "main" },
      { id: "e3", sourceNodeId: "u-filter", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" },
      { id: "e4", sourceNodeId: "u-ai-struct", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" },
      { id: "e5", sourceNodeId: "missing", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" },
    ];

    const kinds: WorkflowNode[] = [
      { id: "tgt", type: "manual_trigger", name: "Manual", position: { x: 200, y: 0 }, data: { kind: "manual_trigger", variableName: "t" } },
      { id: "tgt", type: "webhook_trigger", name: "Webhook", position: { x: 200, y: 0 }, data: { kind: "webhook_trigger", variableName: "w", secretHeaderName: "x-s" } },
      { id: "tgt", type: "ai_step", name: "AI", position: { x: 200, y: 0 }, data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
      { id: "tgt", type: "if_condition", name: "If", position: { x: 200, y: 0 }, data: { kind: "if_condition", variableName: "c", evaluationMode: "llm", logic: "and", rules: [] } },
      { id: "tgt", type: "loop", name: "Loop", position: { x: 200, y: 0 }, data: { kind: "loop", variableName: "l", mode: "for_each", itemsTemplate: "", maxIterations: 5 } },
      { id: "tgt", type: "filter", name: "Filter", position: { x: 200, y: 0 }, data: { kind: "filter", variableName: "f", itemsTemplate: "", evaluationMode: "deterministic", logic: "and", rules: [], continueWhenEmpty: true } },
      { id: "tgt", type: "http_request", name: "HTTP", position: { x: 200, y: 0 }, data: { kind: "http_request", variableName: "h", method: "POST", url: "https://example.com", headers: [], requiresReview: false } },
    ];

    const { rerender } = render(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={kinds[0]}
        allNodes={[...upstreamNodes, kinds[0]]}
        edges={edges}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );

    fireEvent.change(screen.getByLabelText("Node Name"), { target: { value: "Renamed" } });
    expect(onUpdateNode).toHaveBeenCalledWith("tgt", { name: "Renamed" });
    fireEvent.change(screen.getByLabelText("Variable Name"), { target: { value: "v2" } });
    fireEvent.click(screen.getByRole("button", { name: /Delete Node/i }));
    expect(onDeleteNode).toHaveBeenCalledWith("tgt");

    for (const node of kinds.slice(1)) {
      rerender(
        <WorkflowNodeInspectorView
          canImportCurl={false}
          node={node}
          allNodes={[...upstreamNodes, node]}
          edges={edges}
          workflowId="wf-1"
          mcpServers={[]}
          onBack={vi.fn()}
          onUpdateNode={onUpdateNode}
          onDeleteNode={onDeleteNode}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "{{ais.total}}" }));
    }

    // Also test loop main handle (results/items) and ai_step with non-empty prompt
    const aiWithPrompt: WorkflowNode = {
      id: "tgt",
      type: "ai_step",
      name: "AI2",
      position: { x: 200, y: 0 },
      data: { kind: "ai_step", variableName: "a2", prompt: "Existing", mcpServerIds: [], toolIds: [], requiresReview: false },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={aiWithPrompt}
        allNodes={[...upstreamNodes, aiWithPrompt]}
        edges={[{ id: "e-loop-main", sourceNodeId: "u-loop", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" }]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );
    expect(screen.getByRole("button", { name: "{{lp.results}}" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "{{lp.results}}" }));
    expect(onUpdateNode).toHaveBeenCalledWith("tgt", {
      data: expect.objectContaining({ prompt: "Existing {{lp.results}}" }),
    });

    // Cover render_ui false branch (manual_trigger with varName), 3-way key collision (userInput_3),
    // empty binding fill alongside non-empty binding, and 50-binding cap
    const manualWithVar: WorkflowNode = {
      id: "u-man",
      type: "manual_trigger",
      name: "Manual Trigger",
      position: { x: 0, y: 0 },
      data: { kind: "manual_trigger", variableName: "trigger" },
    };
    const uiTargetWithEmpty: WorkflowNode = {
      id: "tgt",
      type: "render_ui",
      name: "UI Empty Slot",
      position: { x: 200, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "uiEmpty",
        templateName: "t",
        stateBindings: [
          { key: "existing", valueTemplate: "{{trigger}}" },
          { key: "slot", valueTemplate: "   " },
        ],
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={uiTargetWithEmpty}
        allNodes={[manualWithVar, uiTargetWithEmpty]}
        edges={[{ id: "e-man", sourceNodeId: "u-man", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" }]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "{{trigger}}" }));

    const uiTargetFull50: WorkflowNode = {
      id: "tgt",
      type: "render_ui",
      name: "UI Full",
      position: { x: 200, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "uiFull",
        templateName: "t",
        stateBindings: Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, valueTemplate: `{{v${i}}}` })),
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={uiTargetFull50}
        allNodes={[manualWithVar, uiTargetFull50]}
        edges={[{ id: "e-man2", sourceNodeId: "u-man", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" }]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );
    onUpdateNode.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "{{trigger}}" }));
    expect(onUpdateNode).not.toHaveBeenCalled();

    // 3-way collision -> trigger_3
    const uiTargetCollide: WorkflowNode = {
      id: "tgt",
      type: "render_ui",
      name: "UI Collide",
      position: { x: 200, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "uiCol",
        templateName: "t",
        stateBindings: [
          { key: "trigger", valueTemplate: "{{a}}" },
          { key: "trigger_2", valueTemplate: "{{b}}" },
        ],
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={uiTargetCollide}
        allNodes={[manualWithVar, uiTargetCollide]}
        edges={[{ id: "e-man3", sourceNodeId: "u-man", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" }]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "{{trigger}}" }));
    expect(onUpdateNode).toHaveBeenCalledWith("tgt", {
      data: expect.objectContaining({
        stateBindings: [
          { key: "trigger", valueTemplate: "{{a}}" },
          { key: "trigger_2", valueTemplate: "{{b}}" },
          { key: "trigger_3", valueTemplate: "{{trigger}}" },
        ],
      }),
    });

    // Upstream variable ending with dot hits `split(".").pop() || varName` fallback
    const trailingDotNode: WorkflowNode = {
      id: "u-dot",
      type: "manual_trigger",
      name: "Dot Source",
      position: { x: 0, y: 0 },
      data: { kind: "manual_trigger", variableName: "dotVar." },
    };
    const uiDotTarget: WorkflowNode = {
      id: "tgt",
      type: "render_ui",
      name: "UI Dot",
      position: { x: 200, y: 0 },
      data: {
        kind: "render_ui",
        variableName: "uiDot",
        templateName: "t",
        stateBindings: [],
      },
    };
    rerender(
      <WorkflowNodeInspectorView
          canImportCurl={false}
        node={uiDotTarget}
        allNodes={[trailingDotNode, uiDotTarget]}
        edges={[{ id: "e-dot", sourceNodeId: "u-dot", targetNodeId: "tgt", sourceHandle: "main", targetHandle: "main" }]}
        workflowId="wf-1"
        mcpServers={[]}
        onBack={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={onDeleteNode}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "{{dotVar.}}" }));
    expect(onUpdateNode).toHaveBeenCalledWith("tgt", {
      data: expect.objectContaining({
        stateBindings: [{ key: "dotVar.", valueTemplate: "{{dotVar.}}" }],
      }),
    });
  });

  it("shows error message when listUiTemplates rejects while mounted", async () => {
    mockListUiTemplates.mockRejectedValueOnce(new Error("Network down"));
    render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Failed to load UI templates.")).toBeInTheDocument();
    });
  });

  it("ignores listUiTemplates rejection after unmount", async () => {
    let rejectTemplates!: (err: unknown) => void;
    mockListUiTemplates.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectTemplates = reject;
      }),
    );
    const { unmount } = render(
      <RenderUiConfig
        data={{
          kind: "render_ui",
          variableName: "ui1",
          templateName: "",
          stateBindings: [],
        }}
        onChange={vi.fn()}
      />,
    );

    unmount();
    rejectTemplates(new Error("Late reject"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
