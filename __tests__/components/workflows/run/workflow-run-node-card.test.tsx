import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WorkflowRunNodeCard } from "@/components/workflows/run/workflow-run-node-card";
import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

vi.mock("@/components/chat/message/assistant-message-body", () => ({
  AssistantMessageBody: ({
    content,
    uiSnapshots,
  }: {
    content: string;
    uiSnapshots?: Record<string, string>;
  }) => (
    <div
      data-testid="assistant-message-body"
      data-ui-snapshots={uiSnapshots ? JSON.stringify(uiSnapshots) : ""}
    >
      {content}
    </div>
  ),
}));

vi.mock("@/components/chat/message/response-timeline", () => ({
  ResponseTimeline: () => <div data-testid="response-timeline" />,
}));

const baseNode: WorkflowNode = {
  id: "node-1",
  type: "ai_step",
  name: "Extract Invoices",
  position: { x: 0, y: 0 },
  data: {
    kind: "ai_step",
    variableName: "step1",
    prompt: "Extract invoices",
    tools: [],
  },
};

describe("WorkflowRunNodeCard", () => {
  it("shows tool activity without requiring reasoning text", () => {
    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={{
          status: "completed",
          toolCalls: [{ toolCallId: "call-1", toolName: "search", args: {}, status: "complete" }],
        }}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );
    expect(screen.getByTestId("response-timeline")).toBeInTheDocument();
  });

  it("shows a pending node and ignores unrelated keyboard input", () => {
    const onClick = vi.fn();
    render(
      <WorkflowRunNodeCard node={baseNode} isSelected={false} onClick={onClick} />,
    );
    const header = screen.getByRole("button", { name: "Select Extract Invoices" });
    expect(screen.getByText("pending")).toBeInTheDocument();
    fireEvent.keyDown(header, { key: "Escape" });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText("Extract Invoices"), { key: "Enter" });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows false branches, HTTP errors and output without selecting on text interaction", () => {
    const onClick = vi.fn();
    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={{
          status: "failed",
          branchTaken: "false",
          httpResponse: { status: 500, statusText: "Server Error" },
          summary: "Execution failed",
          errorMessage: "Try again",
        }}
        isSelected={true}
        onClick={onClick}
      />,
    );
    expect(screen.getByText("Branch: false")).toBeVisible();
    expect(screen.getByText("HTTP 500 Server Error")).toBeVisible();
    expect(screen.getByText("Try again")).toBeVisible();
    fireEvent.keyDown(screen.getByTestId("assistant-message-body"), { key: "a" });
    expect(onClick).not.toHaveBeenCalled();
  });
  it("renders structured JSON output card when state.structuredOutput is present", () => {
    const state: WorkflowNodeRunState = {
      status: "completed",
      summary: '{"count":2,"items":["a","b"]}',
      structuredOutput: {
        count: 2,
        items: ["a", "b"],
      },
    };

    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={state}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByText("Structured Output")).toBeInTheDocument();
    expect(screen.getByText(/"count": 2/)).toBeInTheDocument();
    expect(screen.getByText(/"items": \[/)).toBeInTheDocument();
    expect(
      screen.queryByTestId("assistant-message-body"),
    ).not.toBeInTheDocument();
  });

  it("renders markdown body when structuredOutput is absent", () => {
    const state: WorkflowNodeRunState = {
      status: "completed",
      summary: "Hello **world**",
    };

    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={state}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.queryByText("Structured Output")).not.toBeInTheDocument();
    expect(screen.getByTestId("assistant-message-body")).toHaveTextContent(
      "Hello **world**",
    );
  });

  it("renders matched/total count badge and reasoning when state.filterSummary is present", () => {
    const filterNode: WorkflowNode = {
      id: "filter-1",
      type: "filter",
      name: "High Priority Filter",
      position: { x: 0, y: 0 },
      data: {
        kind: "filter",
        variableName: "filter1",
        items: "{{step1.items}}",
        mode: "deterministic",
        rules: [],
      },
    };
    const state: WorkflowNodeRunState = {
      status: "completed",
      filterSummary: {
        kept: 3,
        total: 5,
        reasoning: "Kept high-priority items",
      },
    };

    render(
      <WorkflowRunNodeCard
        node={filterNode}
        state={state}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByText("Matched: 3/5")).toBeInTheDocument();
    expect(screen.getByText("Kept high-priority items")).toBeInTheDocument();
  });

  it("renders completed/total iterations summary when state.loopSummary is present", () => {
    const loopNode: WorkflowNode = {
      id: "loop-1",
      type: "loop",
      name: "Process Items",
      position: { x: 0, y: 0 },
      data: {
        kind: "loop",
        variableName: "loop1",
        mode: "for_each",
        items: "{{filter1.items}}",
      },
    };
    const state: WorkflowNodeRunState = {
      status: "completed",
      loopSummary: {
        iterations: 4,
        totalItems: 5,
        truncated: true,
      },
    };

    render(
      <WorkflowRunNodeCard
        node={loopNode}
        state={state}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByText("Iterations: 4/5")).toBeInTheDocument();
    expect(screen.getByText("Truncated")).toBeInTheDocument();
  });

  it("supports keyboard activation on node card header and stops propagation from output buttons", () => {
    const onClick = vi.fn();
    const state: WorkflowNodeRunState = {
      status: "completed",
      summary: "Hello",
    };

    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={state}
        isSelected={false}
        onClick={onClick}
      />,
    );

    const headerBtn = screen.getByRole("button", {
      name: "Select Extract Invoices",
    });
    fireEvent.keyDown(headerBtn, { key: "Enter" });
    expect(onClick).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(headerBtn, { key: " " });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("forwards uiSnapshots from node state to AssistantMessageBody", () => {
    const snapshots = { abc: '{"root":"x","elements":{}}' };
    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={{
          status: "completed",
          summary: "Rendered widget",
          uiSnapshots: snapshots,
        }}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByTestId("assistant-message-body")).toHaveAttribute(
      "data-ui-snapshots",
      JSON.stringify(snapshots),
    );
  });

  it("renders collapsible Submitted Input details when state.userInput is non-empty and stops click propagation", () => {
    const onClick = vi.fn();
    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={{
          status: "completed",
          summary: "Rendered form",
          userInput: { reviewer: "Alice", approved: true },
        }}
        isSelected={false}
        onClick={onClick}
      />,
    );

    const summary = screen.getByText("Submitted Input");
    expect(summary).toBeInTheDocument();
    fireEvent.click(summary);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.getByText(/"reviewer": "Alice"/)).toBeInTheDocument();
    expect(screen.getByText(/"approved": true/)).toBeInTheDocument();
  });

  it("renders empty state when structuredOutput is present with no body or userInput", () => {
    render(
      <WorkflowRunNodeCard
        node={baseNode}
        state={{
          status: "completed",
          structuredOutput: { ok: true },
          userInput: {},
        }}
        isSelected={false}
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByText("Structured Output")).toBeInTheDocument();
    expect(screen.queryByText("Submitted Input")).not.toBeInTheDocument();
  });
});
