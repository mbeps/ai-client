import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@xyflow/react", () => ({
  Handle: ({
    id,
    type,
    position,
  }: {
    id?: string;
    type: string;
    position: string;
  }) => (
    <div
      data-testid={`handle-${type}-${id ?? "default"}`}
      data-position={position}
    />
  ),
  NodeToolbar: ({
    children,
    isVisible,
  }: {
    children: React.ReactNode;
    isVisible?: boolean;
  }) => (isVisible ? <div data-testid="node-toolbar">{children}</div> : null),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

import { WORKFLOW_NODE_TYPES } from "@/components/workflows/canvas/node-types";
import { AiStepNode } from "@/components/workflows/canvas/nodes/ai-step-node";
import { FilterNode } from "@/components/workflows/canvas/nodes/filter-node";
import { HttpRequestNode } from "@/components/workflows/canvas/nodes/http-request-node";
import { IfConditionNode } from "@/components/workflows/canvas/nodes/if-condition-node";
import { LoopNode } from "@/components/workflows/canvas/nodes/loop-node";
import { ManualTriggerNode } from "@/components/workflows/canvas/nodes/manual-trigger-node";
import { ScheduleTriggerNode } from "@/components/workflows/canvas/nodes/schedule-trigger-node";
import { WebhookTriggerNode } from "@/components/workflows/canvas/nodes/webhook-trigger-node";
import type { IfConditionRule } from "@/types/workflows/workflow";

const rules: IfConditionRule[] = [
  { id: "rule-1", leftTemplate: "{{item.name}}", operator: "is_not_empty" },
  { id: "rule-2", leftTemplate: "{{item.priority}}", operator: "gt", rightValue: "1" },
];

describe("Workflow Custom Nodes & Registry", () => {
  it("exports module-scope WORKFLOW_NODE_TYPES with all 9 node types", () => {
    expect(Object.keys(WORKFLOW_NODE_TYPES).sort()).toEqual([
      "ai_step",
      "filter",
      "http_request",
      "if_condition",
      "loop",
      "manual_trigger",
      "render_ui",
      "schedule_trigger",
      "webhook_trigger",
    ]);
  });

  it("renders ManualTriggerNode and WebhookTriggerNode with right source handles", () => {
    render(
      <>
        <ManualTriggerNode
          id="n1"
          selected={false}
          data={{
            label: "Start Flow",
            requiresFileUpload: true,
            nodeData: {
              kind: "manual_trigger",
              variableName: "trigger",
            },
          }}
        />
        <WebhookTriggerNode
          id="n2"
          selected={false}
          data={{
            label: "Stripe Hook",
            nodeData: {
              kind: "webhook_trigger",
              variableName: "webhook",
            },
          }}
        />
      </>,
    );

    expect(screen.getByText("Start Flow")).toBeInTheDocument();
    expect(screen.getByText("{{trigger}}")).toBeInTheDocument();
    expect(screen.getByText("Files")).toBeInTheDocument();
    expect(screen.getByText("Stripe Hook")).toBeInTheDocument();
    expect(screen.getByText("POST")).toBeInTheDocument();
    expect(screen.getAllByTestId("handle-source-main")).toHaveLength(2);
  });

  it.each([
    ["https://api.example.com/notify", "https://api.example.com/notify"],
    ["", "Configure URL..."],
  ])("renders a workflow request with URL %j", (url, displayUrl) => {
    render(
      <>
        <AiStepNode
          id="n3"
          selected={true}
          data={{
            label: "Summarize",
            status: "running",
            nodeData: {
              kind: "ai_step",
              variableName: "step1",
              prompt: "Summarize {{trigger.text}}",
              mcpServerIds: [],
              toolIds: ["Internal:tool:manage_artifact"],
              requiresReview: true,
              canvasMode: "markdown",
            },
          }}
        />
        <HttpRequestNode
          id="n4"
          selected={false}
          data={{
            label: "Send Webhook",
            status: "failed",
            nodeData: {
              kind: "http_request",
              variableName: "notify",
              method: "POST",
              url,
              headers: [],
            },
          }}
        />
      </>,
    );

    expect(screen.getByText("Summarize")).toBeInTheDocument();
    expect(screen.getByText("Review")).toBeInTheDocument();
    expect(screen.getByText("markdown")).toBeInTheDocument();
    expect(screen.getByText("Send Webhook")).toBeInTheDocument();
    expect(screen.getByText(displayUrl)).toBeInTheDocument();
    expect(screen.getByText("POST")).toBeInTheDocument();
  });

  it("renders IfConditionNode with explicit true and false right source handles", () => {
    render(
      <IfConditionNode
        id="n5"
        selected={false}
        data={{
          label: "Check Priority",
          status: "completed",
          nodeData: {
            kind: "if_condition",
            variableName: "branch1",
            evaluationMode: "hybrid",
            logic: "and",
            rules: [],
          },
        }}
      />,
    );

    expect(screen.getByText("Check Priority")).toBeInTheDocument();
    expect(screen.getByText("Hybrid")).toBeInTheDocument();
    expect(screen.getByTestId("handle-target-main")).toBeInTheDocument();
    expect(screen.getByTestId("handle-source-true")).toBeInTheDocument();
    expect(screen.getByTestId("handle-source-false")).toBeInTheDocument();
  });

  it.each([[1, "1 rule"], [2, "2 rules"]] as const)(
    "shows the rule count for a branch with %i rules",
    (count, label) => {
      render(
        <IfConditionNode
          id="branch"
          data={{
            label: "Branch",
            nodeData: {
              kind: "if_condition",
              variableName: "branch",
              evaluationMode: "deterministic",
              logic: "and",
              rules: rules.slice(0, count),
            },
          }}
        />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
    },
  );

  it.each([
    ["deterministic", 0, "Rules", null],
    ["deterministic", 1, "Rules", "1 rule"],
    ["deterministic", 2, "Rules", "2 rules"],
    ["llm", 2, "LLM", null],
  ] as const)("labels a %s filter with %i configured rules", (mode, count, modeLabel, countLabel) => {
    render(
      <FilterNode
        id="filter"
        data={{
          label: "Filter",
          nodeData: {
            kind: "filter",
            variableName: "filtered",
            itemsTemplate: "{{trigger.items}}",
            evaluationMode: mode,
            logic: "and",
            rules: rules.slice(0, count),
          },
        }}
      />,
    );
    expect(screen.getByText(modeLabel)).toBeInTheDocument();
    if (countLabel) expect(screen.getByText(countLabel)).toBeInTheDocument();
    else expect(screen.queryByText(/^\d+ rules?$/)).not.toBeInTheDocument();
  });

  it.each([
    ["count", 3, "3x"],
    ["count", undefined, "1x"],
    ["for_each", undefined, "max 20"],
  ] as const)("displays limits for a %s loop with count %s", (mode, count, limit) => {
    render(
      <LoopNode
        id="loop"
        data={{
          label: "Repeat",
          nodeData: {
            kind: "loop",
            variableName: "loop",
            mode,
            count,
            maxIterations: 20,
          },
        }}
      />,
    );
    expect(screen.getByText(limit)).toBeInTheDocument();
    expect(screen.getByTestId("handle-source-body")).toBeInTheDocument();
    expect(screen.getByTestId("handle-source-done")).toBeInTheDocument();
  });

  it("shows structured output instead of a canvas format and pluralizes tools", () => {
    render(
      <AiStepNode
        id="structured"
        data={{
          label: "Structured",
          nodeData: {
            kind: "ai_step",
            variableName: "step",
            prompt: "Return a structured response",
            mcpServerIds: [],
            toolIds: ["lookup", "search"],
            requiresReview: false,
            outputMode: "structured",
            canvasMode: "markdown",
          },
        }}
      />,
    );
    expect(screen.getByText("JSON")).toBeInTheDocument();
    expect(screen.getByText("2 tools")).toBeInTheDocument();
    expect(screen.queryByText("markdown")).not.toBeInTheDocument();
  });

  it("renders AiStepNode linked agent badge, Missing agent badge, and Needs info indicator", () => {
    render(
      <>
        <AiStepNode
          id="a1"
          selected={false}
          data={{
            label: "Linked",
            linkedAgent: { id: "agent-1", name: "Researcher" },
            nodeData: {
              kind: "ai_step",
              variableName: "step1",
              agentId: "agent-1",
              prompt: "",
              mcpServerIds: [],
              toolIds: [],
            },
          }}
        />
        <AiStepNode
          id="a2"
          selected={false}
          data={{
            label: "Broken",
            missingAgent: true,
            nodeData: {
              kind: "ai_step",
              variableName: "step2",
              agentId: "agent-deleted",
              prompt: "",
              mcpServerIds: [],
              toolIds: [],
            },
          }}
        />
        <AiStepNode
          id="a3"
          selected={false}
          data={{
            label: "Empty",
            nodeData: {
              kind: "ai_step",
              variableName: "step3",
              prompt: "",
              mcpServerIds: [],
              toolIds: [],
            },
          }}
        />
      </>,
    );

    expect(screen.getByText("Researcher")).toBeInTheDocument();
    expect(screen.getByText("Missing agent")).toBeInTheDocument();
    expect(screen.getByText("Needs info")).toBeInTheDocument();
  });

  it("renders ScheduleTriggerNode with plain-English summary, paused badge, and defaults", () => {
    render(
      <>
        <ScheduleTriggerNode
          id="s1"
          selected={false}
          data={{
            label: "Morning Digest",
            nodeData: {
              kind: "schedule_trigger",
              variableName: "morningDigest",
              cronExpression: "0 9 * * 1-5",
              timezone: "America/New_York",
              enabled: true,
            },
          }}
        />
        <ScheduleTriggerNode
          id="s2"
          selected={false}
          data={{
            label: "Paused Job",
            nodeData: {
              kind: "schedule_trigger",
              variableName: "pausedJob",
              cronExpression: "0 9 * * *",
              timezone: "UTC",
              enabled: false,
            },
          }}
        />
        <ScheduleTriggerNode
          id="s3"
          selected={false}
          data={{
            label: "Default Schedule",
            nodeData: {
              kind: "schedule_trigger",
              variableName: "defaultSched",
            } as never,
          }}
        />
      </>,
    );

    expect(screen.getByText("Morning Digest")).toBeInTheDocument();
    expect(screen.getByText("Every weekday at 9:00 AM")).toBeInTheDocument();
    expect(screen.getByText("America/New_York")).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByText("Every day at 9:00 AM")).toBeInTheDocument();
    expect(screen.getAllByTestId("handle-source-main")).toHaveLength(3);
  });
});
