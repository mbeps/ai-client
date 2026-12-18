import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowNode } from "@/types/workflows/workflow";
import type { Agent } from "@/types/agent/agent";
import type { Connection } from "@xyflow/react";
import { renderToString } from "react-dom/server";

let capturedReactFlowProps: Record<string, unknown> = {};

const mockReactFlowInstance = {
  screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }),
  fitView: vi.fn(),
};

vi.mock("@xyflow/react", async (importOriginal) => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ReactFlow: (props: Record<string, unknown>) => {
    capturedReactFlowProps = props;
    return (
      <div data-testid="react-flow">
        {props.children as React.ReactNode}
      </div>
    );
  },
  Background: () => <div />,
  Controls: () => <div />,
  MiniMap: () => <div />,
  Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Handle: () => <div />,
  NodeToolbar: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
  addEdge: (await importOriginal<typeof import("@xyflow/react")>()).addEdge,
  useReactFlow: () => mockReactFlowInstance,
}));

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: () => <div />,
}));

vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: () => <div />,
}));
vi.mock("@/components/workflows/editor/workflow-builder-chat", () => ({
  WorkflowBuilderChat: () => <p>Workflow builder chat</p>,
}));

import { WorkflowCanvas } from "@/components/workflows/canvas/workflow-canvas";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";

const sampleNodes: WorkflowNode[] = [
  {
    id: "n1",
    type: "manual_trigger",
    name: "Manual Trigger",
    position: { x: 80, y: 180 },
    data: {
      kind: "manual_trigger",
      variableName: "trigger",
      requiresFileUpload: false,
    },
  },
];

describe("WorkflowCanvas", () => {
  beforeEach(() => {
    useWorkflowEditorStore.setState({ selectedNodeId: null });
  });

  const step: WorkflowNode = {
    id: "step", name: "Step", type: "ai_step", position: { x: 80, y: 280 },
    data: {
      kind: "ai_step", variableName: "step", agentId: "agent-1",
      prompt: "", requiresReview: false, toolIds: [], mcpServerIds: [],
    },
  };
  const agent = { id: "agent-1", name: "Editor", subagentIds: [] } as Agent;

  it("round-trips graph edits and ignores incomplete, self-referential, or read-only connections", () => {
    const onEdgesChange = vi.fn();
    const onNodesChange = vi.fn();
    const props = { workflowId: "wf-1", nodes: [...sampleNodes, step], edges: [], onEdgesChange, onNodesChange };
    const { rerender } = render(<WorkflowCanvas {...props} />);
    const connect = () => capturedReactFlowProps.onConnect as (connection: Connection) => void;
    const changeNodes = () => capturedReactFlowProps.onNodesChange as (changes: { applyTo: (nodes: WorkflowNode[]) => WorkflowNode[] }) => void;
    const changeEdges = () => capturedReactFlowProps.onEdgesChange as (changes: { applyTo: () => [] }) => void;
    const connection = { source: "n1", target: step.id, sourceHandle: null, targetHandle: null };
    connect()({ ...connection, source: "" });
    connect()({ ...connection, target: "" });
    connect()({ ...connection, target: "n1" });
    expect(onEdgesChange).not.toHaveBeenCalled();
    connect()(connection);
    expect(onEdgesChange).toHaveBeenCalledWith([expect.objectContaining({
      sourceNodeId: "n1", targetNodeId: step.id, sourceHandle: "main", targetHandle: "main",
    })]);
    changeNodes()({
      applyTo: (nodes) => nodes.map((node) =>
        node.id === step.id ? { ...node, position: { x: 10, y: 15 } } : node,
      ),
    });
    expect(onNodesChange).toHaveBeenLastCalledWith([sampleNodes[0], { ...step, position: { x: 10, y: 15 } }]);
    changeNodes()({ applyTo: (nodes) => nodes.filter((node) => node.id !== step.id) });
    expect(onNodesChange).toHaveBeenLastCalledWith(sampleNodes);

    onEdgesChange.mockClear();
    onNodesChange.mockClear();
    rerender(<WorkflowCanvas {...props} readOnly />);
    act(() => {
      connect()(connection);
      changeNodes()({ applyTo: () => [] });
      changeEdges()({ applyTo: () => [] });
      (capturedReactFlowProps.onNodeDoubleClick as Function)({}, { id: step.id });
    });
    expect(onEdgesChange).not.toHaveBeenCalled();
    expect(onNodesChange).not.toHaveBeenCalled();

    rerender(<WorkflowCanvas workflowId="wf-1" nodes={props.nodes} edges={[]} />);
    act(() => {
      connect()(connection);
      changeNodes()({ applyTo: () => [] });
      changeEdges()({ applyTo: () => [] });
    });
  });

  it("maps linked agent and node status, opens the inspector, and uses the latest delete handler", () => {
    const onDeleteNode = vi.fn();
    const newDeleteHandler = vi.fn();
    const onAutoLayout = vi.fn();
    const onRunWorkflow = vi.fn();
    const onSelectNode = vi.fn();
    const onPanelModeChange = vi.fn();
    const onAddNode = vi.fn();
    const onUpdateNode = vi.fn();
    const props = {
      workflowId: "wf-1", nodes: [...sampleNodes, step], edges: [], agents: [agent],
      onDeleteNode, onAutoLayout, onRunWorkflow, onSelectNode, onAddNode, onUpdateNode,
      onPanelModeChange, nodeStates: { [step.id]: { status: "running" as const } },
    };
    const { rerender } = render(<WorkflowCanvas {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Auto-Layout" }));
    fireEvent.click(screen.getByRole("button", { name: "Run Workflow" }));
    expect(onAutoLayout).toHaveBeenCalledOnce();
    expect(onRunWorkflow).toHaveBeenCalledOnce();
    const [linked] = (capturedReactFlowProps.nodes as Array<{ id: string; data: { onConfigure: (id: string) => void; onDelete: (id: string) => void } }>).filter(({ id }) => id === step.id);
    expect(linked.data).toMatchObject({ status: "running", linkedAgent: { id: agent.id, name: "Editor" }, missingAgent: false });
    act(() => linked.data.onConfigure(step.id));
    expect(onSelectNode).toHaveBeenLastCalledWith(step.id);
    expect(onPanelModeChange).toHaveBeenLastCalledWith("build");
    rerender(<WorkflowCanvas {...props} onDeleteNode={newDeleteHandler} />);
    act(() => linked.data.onDelete(step.id));
    expect(onDeleteNode).not.toHaveBeenCalled();
    expect(newDeleteHandler).toHaveBeenCalledExactlyOnceWith(step.id);
    act(() => (capturedReactFlowProps.onNodeDoubleClick as Function)({}, { id: step.id }));
    expect(onPanelModeChange).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: /Editor/ }));
    expect(onAddNode).toHaveBeenCalledWith("ai_step", expect.any(Object), expect.objectContaining({
      data: expect.objectContaining({ agentId: agent.id }),
    }));
  });

  it("opens the studio drawer on mobile", () => {
    const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: true, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(() => false),
    }));
    try {
      render(<WorkflowCanvas
        workflowId="wf-1" nodes={sampleNodes} edges={[]}
        onUpdateNode={vi.fn()} onDeleteNode={vi.fn()}
      />);
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open studio panel (mobile)" }));
      const dialog = screen.getByRole("dialog", { name: "Workflow Studio Panel" });
      expect(dialog).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      act(() => (capturedReactFlowProps.onNodeDoubleClick as Function)({}, { id: "n1" }));
      expect(screen.getByRole("dialog", { name: "Workflow Studio Panel" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Back to palette" })).toBeInTheDocument();
    } finally {
      media.mockRestore();
    }
  });

  it("switches between the build and chat panels and tolerates missing matchMedia", () => {
    const props = {
      workflowId: "wf-1", nodes: sampleNodes, edges: [], onUpdateNode: vi.fn(), onDeleteNode: vi.fn(),
    };
    const originalMatchMedia = window.matchMedia;
    try {
      Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: undefined });
      render(<WorkflowCanvas {...props} />);
      const chat = screen.getByRole("tab", { name: "AI Chat" });
      fireEvent.click(chat);
      expect(chat).toHaveAttribute("aria-selected", "true");
      expect(screen.getByText("Workflow builder chat")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("tab", { name: "Build" }));
      expect(screen.getByPlaceholderText(/Search nodes/)).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: originalMatchMedia });
    }
  });

  it("renders a closed mobile drawer on the server before the viewport is known", () => {
    const props = {
      workflowId: "wf-1", nodes: sampleNodes, edges: [], onUpdateNode: vi.fn(), onDeleteNode: vi.fn(),
    };
    vi.stubGlobal("window", undefined);
    try {
      const markup = renderToString(<WorkflowCanvas {...props} />);
      expect(markup).toContain("Workflow studio panel");
      expect(markup).not.toContain('role="dialog"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("selects node and opens docked inspector on click, returns to palette on back, and hides panel in readOnly", () => {
    const onAddNode = vi.fn();
    const { rerender } = render(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={sampleNodes}
        edges={[]}
        onNodesChange={vi.fn()}
        onEdgesChange={vi.fn()}
        onAddNode={onAddNode}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
      />,
    );

    // Docked right panel is visible in palette mode initially
    expect(
      screen.getByRole("complementary", { name: /Workflow studio panel/i }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search nodes/i)).toBeInTheDocument();

    const onNodeClick = capturedReactFlowProps.onNodeClick as
      | ((event: unknown, node: { id: string }) => void)
      | undefined;
    const onPaneClick = capturedReactFlowProps.onPaneClick as
      | (() => void)
      | undefined;

    act(() => {
      onNodeClick?.({}, { id: "n1" });
    });

    const rfNodesAfterClick = capturedReactFlowProps.nodes as Array<{
      id: string;
      selected?: boolean;
    }>;
    expect(rfNodesAfterClick[0]?.selected).toBe(true);
    expect(
      screen.getByRole("button", { name: /Back to palette/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Back to palette/i }));
    expect(
      screen.queryByRole("button", { name: /Back to palette/i }),
    ).toBeNull();
    expect(screen.getByPlaceholderText(/Search nodes/i)).toBeInTheDocument();

    // Instant node drop from palette adds node & opens inspector without modal staging
    fireEvent.click(screen.getByRole("button", { name: /AI Agent/i }));
    expect(onAddNode).toHaveBeenCalledWith(
      "ai_step",
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
      expect.objectContaining({ type: "ai_step" }),
    );

    act(() => {
      onPaneClick?.();
    });

    // Toggle studio sidebar OFF and back ON
    fireEvent.click(screen.getByRole("button", { name: /Close studio panel/i }));
    expect(
      screen.queryByRole("complementary", { name: /Workflow studio panel/i }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open studio panel" }));
    expect(
      screen.getByRole("complementary", { name: /Workflow studio panel/i }),
    ).toBeInTheDocument();

    // readOnly mode hides right panel cleanly
    rerender(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={sampleNodes}
        edges={[]}
        readOnly
      />,
    );
    expect(
      screen.queryByRole("complementary", { name: /Workflow studio panel/i }),
    ).toBeNull();
  });

  it("preserves measured node dimensions without calling onNodesChange on dimension-only updates", () => {
    const onNodesChange = vi.fn();

    const { rerender } = render(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={sampleNodes}
        edges={[]}
        onNodesChange={onNodesChange}
        onEdgesChange={vi.fn()}
        onAddNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
      />,
    );

    const rfOnNodesChange = capturedReactFlowProps.onNodesChange as (
      changeset: {
        applyTo: (
          nodes: Array<Record<string, unknown>>,
        ) => Array<Record<string, unknown>>;
      },
    ) => void;

    rfOnNodesChange({
      applyTo: (prev) =>
        prev.map((n) => ({
          ...n,
          measured: { width: 256, height: 96 },
        })),
    });

    expect(onNodesChange).not.toHaveBeenCalled();

    rerender(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={[...sampleNodes]}
        edges={[]}
        onNodesChange={onNodesChange}
        onEdgesChange={vi.fn()}
        onAddNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
      />,
    );

    const rfNodes = capturedReactFlowProps.nodes as Array<{
      id: string;
      measured?: { width: number; height: number };
    }>;
    expect(rfNodes[0]?.measured).toEqual({ width: 256, height: 96 });
  });

  it("supports controlled selectedNodeId/onSelectNode, preserves selectedEdgeIds, and removes edges cleanly", () => {
    const onSelectNode = vi.fn();
    const onEdgesChange = vi.fn();
    const sampleEdges = [
      {
        id: "e1",
        sourceNodeId: "n1",
        targetNodeId: "n2",
        sourceHandle: "main",
        targetHandle: "main",
      },
    ];

    const { rerender } = render(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={sampleNodes}
        edges={sampleEdges}
        selectedNodeId="n1"
        onSelectNode={onSelectNode}
        onNodesChange={vi.fn()}
        onEdgesChange={onEdgesChange}
        onAddNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
      />,
    );

    expect(
      (capturedReactFlowProps.nodes as Array<{ id: string; selected?: boolean }>).find(
        (n) => n.id === "n1",
      )?.selected,
    ).toBe(true);

    // Clicking a node notifies controlled onSelectNode
    const rfOnNodeClick = capturedReactFlowProps.onNodeClick as (
      e: unknown,
      node: { id: string },
    ) => void;
    act(() => {
      rfOnNodeClick({}, { id: "n2" });
    });
    expect(onSelectNode).toHaveBeenCalledWith("n2");

    // Selecting an edge preserves selected state across edge array rebuilds
    const rfOnEdgesChange = capturedReactFlowProps.onEdgesChange as (changeset: {
      applyTo: (edges: Array<Record<string, unknown>>) => Array<Record<string, unknown>>;
    }) => void;
    act(() => {
      rfOnEdgesChange({
        applyTo: (prev) => prev.map((e) => ({ ...e, selected: true })),
      });
    });

    rerender(
      <WorkflowCanvas
        workflowId="wf-1"
        nodes={sampleNodes}
        edges={[...sampleEdges]}
        selectedNodeId="n2"
        onSelectNode={onSelectNode}
        onNodesChange={vi.fn()}
        onEdgesChange={onEdgesChange}
        onAddNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
      />,
    );

    expect(
      (capturedReactFlowProps.edges as Array<{ id: string; selected?: boolean }>)[0]
        ?.selected,
    ).toBe(true);

    // Pane click clears both node selection and selected edges
    const rfOnPaneClick = capturedReactFlowProps.onPaneClick as () => void;
    act(() => {
      rfOnPaneClick();
    });
    expect(onSelectNode).toHaveBeenCalledWith(null);
    expect(
      (capturedReactFlowProps.edges as Array<{ id: string; selected?: boolean }>)[0]
        ?.selected,
    ).toBe(false);

    // Edge removal notifies onEdgesChange
    act(() => {
      (
        capturedReactFlowProps.onEdgesChange as (c: {
          applyTo: () => Array<Record<string, unknown>>;
        }) => void
      )({
        applyTo: () => [],
      });
    });
    expect(onEdgesChange).toHaveBeenCalledWith([]);
  });
});
