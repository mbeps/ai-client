import { describe, expect, it } from "vitest";
import { interruptSubagentResult } from "@/lib/chat/interrupt-subagent-result";

describe("interruptSubagentResult", () => {
  it("marks empty or non-object results as interrupted with a safe error", () => {
    expect(interruptSubagentResult(undefined)).toEqual({
      interrupted: true,
      error: "Tool execution was interrupted",
    });
    expect(interruptSubagentResult(null)).toEqual({
      interrupted: true,
      error: "Tool execution was interrupted",
    });
    expect(interruptSubagentResult("partial")).toEqual({
      interrupted: true,
      error: "Tool execution was interrupted",
    });
  });

  it("converts unfinished nested tool parts to output-error and closes streaming text/reasoning", () => {
    const out = interruptSubagentResult({
      id: "msg-1",
      parts: [
        { type: "text", text: "partial text", state: "streaming" },
        { type: "reasoning", text: "thinking", state: "streaming" },
        { type: "text", text: "done text", state: "done" },
        {
          type: "tool-echo_a",
          toolCallId: "tc-a",
          state: "input-available",
        },
        {
          type: "dynamic-tool",
          toolName: "echo_b",
          toolCallId: "tc-b",
          state: "approval-requested",
        },
        {
          type: "tool-echo_c",
          toolCallId: "tc-c",
          state: "output-available",
          output: { ok: true },
        },
        null,
        { type: "other" },
      ],
    });

    expect(out.interrupted).toBe(true);
    expect(out.error).toBe("Tool execution was interrupted");
    expect(out.parts).toEqual([
      { type: "text", text: "partial text", state: "done" },
      { type: "reasoning", text: "thinking", state: "done" },
      { type: "text", text: "done text", state: "done" },
      {
        type: "tool-echo_a",
        toolCallId: "tc-a",
        state: "output-error",
        errorText: "Tool execution was interrupted",
      },
      {
        type: "dynamic-tool",
        toolName: "echo_b",
        toolCallId: "tc-b",
        state: "output-error",
        errorText: "Tool execution was interrupted",
      },
      {
        type: "tool-echo_c",
        toolCallId: "tc-c",
        state: "output-available",
        output: { ok: true },
      },
      null,
      { type: "other" },
    ]);
  });

  it("handles malformed part fields and all unfinished tool states", () => {
    const parts = [
      [],
      { state: "input-streaming" },
      { type: "dynamic-tool" },
      { type: "tool-x", state: "approval-responded", errorText: "" },
    ];
    expect(interruptSubagentResult({ error: "", parts })).toEqual({
      interrupted: true,
      error: "Tool execution was interrupted",
      parts: [
        [],
        { state: "input-streaming" },
        { type: "dynamic-tool" },
        {
          type: "tool-x",
          state: "output-error",
          errorText: "Tool execution was interrupted",
        },
      ],
    });
    expect(interruptSubagentResult([])).toEqual({
      interrupted: true,
      error: "Tool execution was interrupted",
    });
  });

  it("preserves existing error and errorText values", () => {
    const out = interruptSubagentResult({
      error: "Custom stop error",
      parts: [
        {
          type: "tool-echo",
          state: "input-streaming",
          errorText: "Custom part error",
        },
      ],
    });
    expect(out.error).toBe("Custom stop error");
    expect((out.parts as Array<Record<string, unknown>>)[0].errorText).toBe(
      "Custom part error",
    );
  });
});
