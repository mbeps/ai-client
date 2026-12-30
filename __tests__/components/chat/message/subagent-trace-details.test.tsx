import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/actions/subagents/get-scratchpad", () => ({
  getScratchpadFilesAction: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));
vi.mock("@/components/chat/markdown-renderer", () => ({
  MarkdownRenderer: ({ content }: { content: string }) => (
    <div data-testid="md-findings">{content}</div>
  ),
}));
vi.mock("@/components/chat/message/reasoning-trace-step", () => ({
  ReasoningTraceStep: () => null,
}));
vi.mock("@/components/chat/message/tool-trace-step", () => ({
  ToolTraceStep: () => null,
}));
vi.mock("@/components/chat/message/trace-context-usage", () => ({
  TraceContextUsage: () => null,
}));

import { SubagentTraceDetails } from "@/components/chat/message/subagent-trace-details";

describe("SubagentTraceDetails status prefix stripping (SA3-01)", () => {
  const baseProps = {
    taskBrief: "Check task",
    parsed: {
      toolSteps: [],
      reasoningText: "",
      isStreamingReasoning: false,
      textParts: [],
    },
    isRunning: false,
    canUseScratchpad: false,
    onOpenScratchpad: vi.fn(),
  };

  it("strips the complete longest DONE_WITH_CONCERNS token without leaving _WITH_CONCERNS", () => {
    render(
      <SubagentTraceDetails
        {...baseProps}
        outputText="STATUS: DONE_WITH_CONCERNS - SA3 unique concern"
      />,
    );
    expect(screen.getAllByTestId("md-findings").at(-1)?.textContent).toBe(
      "SA3 unique concern",
    );
  });

  it("strips DONE, BLOCKED, and NEEDS_CONTEXT with markdown wrappers and delimiters", () => {
    const cases = [
      ["**STATUS: DONE** - Clean result", "Clean result"],
      ["STATUS: BLOCKED: Missing key", "Missing key"],
      ["STATUS: NEEDS_CONTEXT — Which file?", "Which file?"],
      ["STATUS: DONE\nLine 2\nSTATUS: DONE kept", "Line 2\nSTATUS: DONE kept"],
    ];

    for (const [input, expected] of cases) {
      const { unmount } = render(
        <SubagentTraceDetails {...baseProps} outputText={input} />,
      );
      expect(screen.getAllByTestId("md-findings").at(-1)?.textContent).toBe(
        expected,
      );
      unmount();
    }
  });

  it("does not strip unknown longer tokens", () => {
    render(
      <SubagentTraceDetails
        {...baseProps}
        outputText="STATUS: DONE_CUSTOM - keep full text"
      />,
    );
    expect(screen.getAllByTestId("md-findings").at(-1)?.textContent).toBe(
      "STATUS: DONE_CUSTOM - keep full text",
    );
  });
});
