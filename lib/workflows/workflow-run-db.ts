import { and, eq, notInArray, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import type { AppError } from "@/types/error/app-error";
import type { WorkflowNodeRunState } from "@/types/workflows/workflow";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/**
 * Updates a non-terminal workflow run record and stamps `updatedAt`.
 * Returns `{ id }` rows matched so callers can detect cancelled/failed runs.
 */
export async function updateActiveWorkflowRun(
  runId: string,
  values: PgUpdateSetSource<typeof workflowRun>,
): Promise<Array<{ id: string }>> {
  return db
    .update(workflowRun)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(
        eq(workflowRun.id, runId),
        notInArray(workflowRun.status, ["completed", "failed"]),
      ),
    )
    .returning({ id: workflowRun.id });
}

/**
 * Marks a workflow run (and optionally the failing node's state) as failed in PostgreSQL
 * and emits an `error` realtime event only if the run was still active.
 */
export async function failWorkflowRun(
  runId: string,
  nodeId: string | undefined,
  errorMessage: string,
  emit: (data: WorkflowStreamEvent) => Promise<void> | void,
  options?: {
    nodeStates?: Record<string, WorkflowNodeRunState>;
    code?: AppError["code"];
    emitMessage?: string;
  },
): Promise<void> {
  let nodeStatesUpdate: PgUpdateSetSource<typeof workflowRun>["nodeStates"];

  if (nodeId !== undefined) {
    if (options?.nodeStates !== undefined) {
      nodeStatesUpdate = {
        ...options.nodeStates,
        [nodeId]: {
          ...options.nodeStates[nodeId],
          status: "failed",
          errorMessage,
        },
      };
    } else {
      const failedPatch = JSON.stringify({ status: "failed", errorMessage });
      nodeStatesUpdate = sql`jsonb_set(coalesce(${workflowRun.nodeStates}, '{}'::jsonb), ARRAY[${nodeId}]::text[], coalesce(${workflowRun.nodeStates} -> ${nodeId}, '{}'::jsonb) || ${failedPatch}::jsonb, true)`;
    }
  }

  const updated = await updateActiveWorkflowRun(runId, {
    status: "failed",
    currentNodeId: nodeId ?? null,
    errorMessage,
    ...(nodeStatesUpdate !== undefined ? { nodeStates: nodeStatesUpdate } : {}),
  });

  if (updated.length > 0) {
    await emit({
      type: "error",
      ...(nodeId !== undefined ? { nodeId } : {}),
      message: options?.emitMessage ?? errorMessage,
      ...(options?.code !== undefined ? { code: options.code } : {}),
    });
  }
}
