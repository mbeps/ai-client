import type { Message } from "@/types/message/message";

/** Input metadata used to derive whether an attachment belongs to the user or an agent. */
export interface ClassifyFileOriginInput {
  role?: Message["role"];
  key?: string;
  workflowRunId?: string | null;
}

/**
 * Classifies an attachment as user-uploaded or agent-generated without requiring
 * a dedicated database column.
 *
 * @param input - Message role, S3 object key, and optional workflow run ID
 * @returns `"agent"` for assistant/workflow/tool outputs, otherwise `"user"`
 */
export function classifyFileOrigin(
  input: ClassifyFileOriginInput,
): "user" | "agent" {
  if (input.role === "assistant") return "agent";
  if (input.workflowRunId?.trim()) return "agent";
  if (
    input.key?.startsWith("agent-outputs/") ||
    input.key?.startsWith("workflow-outputs/")
  ) {
    return "agent";
  }
  return "user";
}
