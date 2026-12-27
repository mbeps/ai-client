import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkflowRightPanel } from "@/components/workflows/canvas/workflow-right-panel";
import { workflowNodeSchema } from "@/schemas/workflows/workflow";
import type { Agent } from "@/types/agent/agent";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { WorkflowNode } from "@/types/workflows/workflow";

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (val: string) => void;
    placeholder?: string;
  }) => (
    <textarea
      aria-label="Prompt Template"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: ({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (val: string) => void;
  }) => (
    <input
      aria-label="Model Override"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    />
  ),
}));

vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ModelReasoningEffortCard: () => null,
}));

vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: () => <div data-testid="tool-picker-list" />,
}));

vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: () => <div data-testid="kb-picker" />,
}));

vi.mock("@/components/chat/skills-picker", () => ({
  SkillsPicker: () => <div data-testid="skills-picker" />,
}));

vi.mock("@/components/shared/subagent-picker", () => ({
  SubagentPicker: () => <div data-testid="subagent-picker" />,
}));

const mockAgent: Agent = {
  id: "agent-1",
  userId: "user-1",
  name: "Researcher",
  description: "Researches topics",
  systemPrompt: "You are a researcher.",
  isBuiltIn: false,
  tools: [],
  knowledgeBaseIds: [],
  skillMode: "inherit",
  skillIds: [],
  subagentIds: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as Agent;

const mockMcpServers: McpServer[] = [];

function makeAiNode(overrides?: Partial<WorkflowNode["data"]>): WorkflowNode {
  return {
    id: "node-1",
    type: "ai_step",
    name: "AI Step 1",
    position: { x: 0, y: 0 },
    data: {
      kind: "ai_step",
      variableName: "ai_step_1",
      prompt: "",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
      ...overrides,
    },
  } as WorkflowNode;
}

describe("WorkflowRightPanel", () => {
  const baseProps = {
    workflowId: "wf-1",
    canImportCurl: true,
    allNodes: [] as WorkflowNode[],
    edges: [],
    mcpServers: mockMcpServers,
    knowledgebases: [],
    skills: [],
    agents: [mockAgent],
    onAddNode: vi.fn(),
    onAddAgentNode: vi.fn(),
    onDeselectNode: vi.fn(),
    onUpdateNode: vi.fn(),
    onDeleteNode: vi.fn(),
  };

  it("keeps cURL drafts node-local and patches only the selected node's request", () => {
    const First: WorkflowNode = {
      id: "request-1",
      type: "http_request",
      name: "First request",
      position: { x: 0, y: 0 },
      data: {
        kind: "http_request",
        variableName: "response",
        method: "POST",
        url: "https://example.com/old",
        headers: [{ key: "X-Test", value: "dummy" }],
        body: "old",
        timeoutMs: 5000,
        requiresReview: true,
      },
    };
    const Second = { ...First, id: "request-2", name: "Second request" };
    const onUpdateNode = vi.fn();
    const Props = { ...baseProps, allNodes: [First, Second], onUpdateNode };
    const { rerender } = render(<WorkflowRightPanel {...Props} selectedNode={First} />);

    fireEvent.click(screen.getByRole("button", { name: "Import cURL" }));
    fireEvent.change(screen.getByLabelText("cURL command"), { target: { value: "curl -F dummy" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply import" }));
    expect(screen.getByRole("alert")).toHaveTextContent("unsupported");
    expect(onUpdateNode).not.toHaveBeenCalled();

    rerender(<WorkflowRightPanel {...Props} selectedNode={Second} />);
    expect(screen.queryByLabelText("cURL command")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import cURL" }));
    expect(screen.getByLabelText("cURL command")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("cURL command"), { target: { value: "curl https://example.com/new" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply import" }));

    const Expected = {
      ...Second.data,
      method: "GET",
      url: "https://example.com/new",
      headers: [],
      body: "",
    };
    expect(onUpdateNode).toHaveBeenCalledExactlyOnceWith(Second.id, { data: Expected });
    const SavedNode = { ...Second, ...onUpdateNode.mock.calls[0][1] };
    expect(workflowNodeSchema.parse(SavedNode)).toEqual({ ...Second, data: Expected });
  });

  it("hides cURL import without blocking shared editors from updating request settings", () => {
    const node = workflowNodeSchema.parse({
      id: "request-1",
      type: "http_request",
      name: "Request",
      position: { x: 0, y: 0 },
      data: {
        kind: "http_request",
        variableName: "response",
        method: "POST",
        url: "https://example.com/items",
        headers: [{ key: "X-Test", value: "dummy" }],
      },
    });
    const onUpdateNode = vi.fn();
    render(
      <WorkflowRightPanel
        {...baseProps}
        canImportCurl={false}
        allNodes={[node]}
        selectedNode={node}
        onUpdateNode={onUpdateNode}
      />,
    );

    expect(screen.queryByRole("button", { name: "Import cURL" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Timeout (ms)"), { target: { value: "4000" } });
    expect(onUpdateNode).toHaveBeenCalledExactlyOnceWith(node.id, {
      data: { ...node.data, timeoutMs: 4000 },
    });
  });

  it("renders palette when selectedNode is null", () => {
    render(<WorkflowRightPanel {...baseProps} selectedNode={null} />);
    expect(screen.getByPlaceholderText(/search/i)).toBeInTheDocument();
    expect(screen.getByText("AI Agent")).toBeInTheDocument();
  });

  it("renders inspector when selectedNode is provided and calls onDeselectNode on back", () => {
    const onDeselectNode = vi.fn();
    const node = makeAiNode({ prompt: "Summarize" });
    render(
      <WorkflowRightPanel
        {...baseProps}
        allNodes={[node]}
        selectedNode={node}
        onDeselectNode={onDeselectNode}
      />,
    );

    const backBtn = screen.getByRole("button", { name: /back to palette/i });
    fireEvent.click(backBtn);
    expect(onDeselectNode).toHaveBeenCalledTimes(1);
  });

  it("shows Needs info badge on Instructions when unlinked prompt is empty", () => {
    const node = makeAiNode({ prompt: "" });
    render(
      <WorkflowRightPanel {...baseProps} allNodes={[node]} selectedNode={node} />,
    );

    expect(screen.getByText("Needs info")).toBeInTheDocument();
    expect(screen.getByLabelText("Prompt Template")).toBeInTheDocument();
  });

  it("shows Linked Agent card with edit link and detach button", () => {
    const onUpdateNode = vi.fn();
    const node = makeAiNode({ agentId: "agent-1", prompt: "" });
    render(
      <WorkflowRightPanel
        {...baseProps}
        allNodes={[node]}
        selectedNode={node}
        onUpdateNode={onUpdateNode}
      />,
    );

    expect(screen.queryByText("Needs info")).not.toBeInTheDocument();
    expect(screen.getByText("Researcher")).toBeInTheDocument();
    const editLink = screen.getByRole("link", { name: /edit agent/i });
    expect(editLink).toHaveAttribute("href", expect.stringContaining("/agents"));

    const detachBtn = screen.getByRole("button", { name: /detach/i });
    fireEvent.click(detachBtn);
    expect(onUpdateNode).toHaveBeenCalledWith("node-1", {
      data: expect.objectContaining({ agentId: undefined }),
    });
  });

  it("shows missing-agent alert when agentId is not found in agents", () => {
    const node = makeAiNode({ agentId: "missing-agent-id" });
    render(
      <WorkflowRightPanel {...baseProps} allNodes={[node]} selectedNode={node} />,
    );

    expect(screen.getByText(/agent not found/i)).toBeInTheDocument();
  });

  it("expands Connected apps, Knowledgebase, Skills, and More accordions and emits updates", () => {
    const onUpdateNode = vi.fn();
    const node = makeAiNode({ prompt: "Hello" });
    render(
      <WorkflowRightPanel
        {...baseProps}
        allNodes={[node]}
        selectedNode={node}
        onUpdateNode={onUpdateNode}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /connected apps/i }));
    expect(screen.getByTestId("tool-picker-list")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^knowledgebase/i }));
    expect(screen.getByTestId("kb-picker")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^skills/i }));
    expect(screen.getByText("Skill Loading Mode")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^more/i }));
    expect(screen.getByLabelText("Model Override")).toBeInTheDocument();
    expect(screen.getByText(/\{\{ai_step_1\}\}/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: /human review gate/i }));
    expect(onUpdateNode).toHaveBeenCalledWith("node-1", {
      data: expect.objectContaining({ requiresReview: true }),
    });
  });

  it("calls onDeleteNode when delete button is clicked", () => {
    const onDeleteNode = vi.fn();
    const node = makeAiNode({ prompt: "Hello" });
    render(
      <WorkflowRightPanel
        {...baseProps}
        allNodes={[node]}
        selectedNode={node}
        onDeleteNode={onDeleteNode}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /delete node/i }));
    expect(onDeleteNode).toHaveBeenCalledWith("node-1");
  });

  it("mounts only mobile Sheet (and single chatSlot) on mobile viewport and only aside on desktop", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 1023px)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      const { rerender } = render(
        <WorkflowRightPanel
          {...baseProps}
          selectedNode={null}
          panelMode="chat"
          chatSlot={<div data-testid="builder-chat-slot">Chat</div>}
          open={true}
          mobileOpen={true}
          onMobileOpenChange={vi.fn()}
        />,
      );

      expect(screen.queryByLabelText("Workflow studio panel")).not.toBeInTheDocument();
      expect(screen.getAllByTestId("builder-chat-slot")).toHaveLength(1);

      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      rerender(
        <WorkflowRightPanel
          {...baseProps}
          selectedNode={null}
          panelMode="chat"
          chatSlot={<div data-testid="builder-chat-slot">Chat</div>}
          open={true}
          mobileOpen={false}
          onMobileOpenChange={vi.fn()}
        />,
      );
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("shows structured output field chips for upstream ai_step and renders schema editor when outputMode is structured", () => {
    const upstreamNode = makeAiNode({
      variableName: "step1",
      outputMode: "structured",
      structuredOutputSchema: {
        fields: [
          {
            id: "f1",
            name: "invoices",
            type: "object_array",
            required: true,
            itemFields: [],
          },
        ],
      },
    });
    const downstreamNode: WorkflowNode = {
      ...makeAiNode({
        variableName: "step2",
        outputMode: "structured",
        structuredOutputSchema: { fields: [] },
      }),
      id: "node-2",
    };

    render(
      <WorkflowRightPanel
        {...baseProps}
        allNodes={[upstreamNode, downstreamNode]}
        edges={[
          {
            id: "e1",
            sourceNodeId: "node-1",
            targetNodeId: "node-2",
            sourceHandle: "main",
          },
        ]}
        selectedNode={downstreamNode}
      />,
    );

    expect(screen.getByText("{{step1}}")).toBeInTheDocument();
    expect(screen.getByText("{{step1.invoices}}")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^more$/i }));
    expect(screen.getByText("Output Schema")).toBeInTheDocument();
  });
});
