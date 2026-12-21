import type { ModelMessage } from "ai";
import type { CompletedToolRecord } from "@/lib/inngest/chat-response/chat-response-types";

/** Builds the model call/result pair needed to continue from completed tools. */
export function buildCompletedToolsMessages(
  tools: readonly CompletedToolRecord[],
): ModelMessage[] {
  if (tools.length === 0) return [];
  return [
    {
      role: "assistant" as const,
      content: tools.map((tc) => ({
        type: "tool-call" as const,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        input: tc.args ?? {},
      })),
    },
    {
      role: "tool" as const,
      content: tools.map((tc) => ({
        type: "tool-result" as const,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        output: {
          type: "text" as const,
          value:
            typeof tc.result === "string"
              ? tc.result
              : JSON.stringify(tc.result ?? "Task completed"),
        },
      })),
    },
  ];
}
