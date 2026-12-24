import { channel, staticSchema } from "inngest/realtime";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/**
 * Realtime channel for streaming visual DAG workflow execution progress per `runId`.
 */
export const workflowRunChannel = channel({
  name: ({ runId }: { runId: string }) => `workflow:${runId}`,
  topics: {
    progress: { schema: staticSchema<WorkflowStreamEvent>() },
  },
});
