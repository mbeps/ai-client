import { and, eq, inArray } from "drizzle-orm";
import type { db } from "@/drizzle/db";
import { workflowSchedule } from "@/drizzle/schemas/workflow-schema";
import { computeNextRunAt } from "@/lib/workflows/schedule-cron";
import type {
  ScheduleTriggerNodeData,
  WorkflowNode,
} from "@/types/workflows/workflow";

/** Minimal Drizzle transaction subset required to synchronize workflow schedules. */
type ScheduleSyncTx = Pick<
  typeof db,
  "select" | "insert" | "update" | "delete"
>;

/** Normalized schedule trigger node entry extracted from a workflow graph. */
interface ScheduleNodeEntry {
  nodeId: string;
  data: ScheduleTriggerNodeData;
}

/** Computed database insert/update/delete plan for a workflow's schedules. */
interface ScheduleMutationPlan {
  removedNodeIds: string[];
  toInsert: Array<typeof workflowSchedule.$inferInsert>;
  toUpdate: Array<{
    id: string;
    cronExpression: string;
    timezone: string;
    enabled: boolean;
    nextRunAt: Date | null;
  }>;
}

/** Diffs desired schedule trigger nodes against existing rows and returns a mutation plan. */
function planScheduleMutations(
  workflowId: string,
  existingRows: Array<typeof workflowSchedule.$inferSelect>,
  scheduleNodes: ScheduleNodeEntry[],
  now: Date,
): ScheduleMutationPlan {
  const existingByNodeId = new Map(
    existingRows.map((row) => [row.nodeId, row]),
  );
  const activeNodeIds = new Set(scheduleNodes.map((entry) => entry.nodeId));
  const removedNodeIds = existingRows
    .filter((row) => !activeNodeIds.has(row.nodeId))
    .map((row) => row.nodeId);

  const toInsert: ScheduleMutationPlan["toInsert"] = [];
  const toUpdate: ScheduleMutationPlan["toUpdate"] = [];

  for (const { nodeId, data } of scheduleNodes) {
    const existing = existingByNodeId.get(nodeId);
    const cronExpression = data.cronExpression.trim();
    const timezone = data.timezone.trim();
    const nextRunAt = data.enabled
      ? computeNextRunAt(cronExpression, timezone, now)
      : null;

    if (!existing) {
      toInsert.push({
        workflowId,
        nodeId,
        cronExpression,
        timezone,
        enabled: data.enabled,
        nextRunAt,
        lastRunAt: null,
      });
      continue;
    }

    const configChanged =
      existing.cronExpression !== cronExpression ||
      existing.timezone !== timezone ||
      existing.enabled !== data.enabled;
    const needsNextRun = data.enabled && existing.nextRunAt === null;

    if (configChanged || needsNextRun) {
      toUpdate.push({
        id: existing.id,
        cronExpression,
        timezone,
        enabled: data.enabled,
        nextRunAt,
      });
    }
  }

  return { removedNodeIds, toInsert, toUpdate };
}

/**
 * Synchronizes `workflow_schedule` rows for a workflow inside the caller's DB transaction.
 * Preserves `lastRunAt` and `nextRunAt` on no-op edits so dragging nodes or renaming the
 * workflow never resets upcoming schedule ticks.
 */
export async function syncWorkflowSchedules(
  tx: ScheduleSyncTx,
  workflowId: string,
  nodes: WorkflowNode[],
  now: Date = new Date(),
): Promise<void> {
  const scheduleNodes: ScheduleNodeEntry[] = nodes
    .filter((node) => node.data.kind === "schedule_trigger")
    .map((node) => ({
      nodeId: node.id,
      data: node.data as ScheduleTriggerNodeData,
    }));

  const existingRows = await tx
    .select()
    .from(workflowSchedule)
    .where(eq(workflowSchedule.workflowId, workflowId));

  if (scheduleNodes.length === 0 && existingRows.length === 0) {
    return;
  }

  const { removedNodeIds, toInsert, toUpdate } = planScheduleMutations(
    workflowId,
    existingRows,
    scheduleNodes,
    now,
  );

  if (removedNodeIds.length > 0) {
    await tx
      .delete(workflowSchedule)
      .where(
        and(
          eq(workflowSchedule.workflowId, workflowId),
          inArray(workflowSchedule.nodeId, removedNodeIds),
        ),
      );
  }

  for (const update of toUpdate) {
    await tx
      .update(workflowSchedule)
      .set({
        cronExpression: update.cronExpression,
        timezone: update.timezone,
        enabled: update.enabled,
        nextRunAt: update.nextRunAt,
        updatedAt: now,
      })
      .where(eq(workflowSchedule.id, update.id));
  }

  if (toInsert.length > 0) {
    await tx.insert(workflowSchedule).values(toInsert);
  }
}
