import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  workflow,
  workflowRun,
  workflowSchedule,
} from "@/drizzle/schemas/workflow-schema";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import {
  fullStorageUserIdsSql,
  getMaxStorageBytes,
} from "@/lib/storage/storage-quota";
import { computeNextRunAt } from "@/lib/workflows/schedule-cron";

const log = getLogger(["app", "inngest", "dispatch-scheduled-workflows"]);

// ponytail: caps each minute tick at 50 due schedules; raise or shard if bursts exceed 50/min
const SCHEDULE_DISPATCH_BATCH_LIMIT = 50;
// ponytail: bounds concurrent run inserts/sends to match dev DB pool max (10)
const SCHEDULE_DISPATCH_CONCURRENCY = 10;

/**
 * Claims each due occurrence together with a pending workflow run. The persisted
 * delivery ID survives a process crash or a lost acknowledgement from Inngest.
 */
export async function runDispatchScheduledWorkflows(
  now: Date = new Date(),
): Promise<{
  claimedCount: number;
  dispatchedCount: number;
  disabledCount: number;
  failedCount: number;
}> {
  const { claimedCount, disabledCount } = await db.transaction(async (tx) => {
    let claimedCount = 0;
    let disabledCount = 0;
    const maxBytes = getMaxStorageBytes();
    const dueConditions = [
      eq(workflowSchedule.enabled, true),
      lte(workflowSchedule.nextRunAt, now),
    ];
    // Filter out full users before LIMIT so overdue schedules from full users
    // stay queued without starving other users or holding locks on skipped rows.
    if (maxBytes !== null) {
      dueConditions.push(
        sql`${workflow.userId} NOT IN (${fullStorageUserIdsSql(maxBytes)})`,
      );
    }

    const dueRows = await tx
      .select({
        id: workflowSchedule.id,
        workflowId: workflowSchedule.workflowId,
        nodeId: workflowSchedule.nodeId,
        userId: workflow.userId,
        cronExpression: workflowSchedule.cronExpression,
        timezone: workflowSchedule.timezone,
        nextRunAt: workflowSchedule.nextRunAt,
      })
      .from(workflowSchedule)
      .innerJoin(workflow, eq(workflowSchedule.workflowId, workflow.id))
      .where(and(...dueConditions))
      .orderBy(workflowSchedule.nextRunAt)
      .limit(SCHEDULE_DISPATCH_BATCH_LIMIT)
      .for("update", { skipLocked: true });

    for (const row of dueRows) {
      const nextRunAt = computeNextRunAt(row.cronExpression, row.timezone, now);

      if (!nextRunAt) {
        disabledCount += 1;
        await tx
          .update(workflowSchedule)
          .set({ enabled: false, nextRunAt: null, updatedAt: now })
          .where(eq(workflowSchedule.id, row.id));
        log.warn("Disabled schedule with uncomputable next run", {
          scheduleId: row.id,
          workflowId: row.workflowId,
          cronExpression: row.cronExpression,
          timezone: row.timezone,
        });
        continue;
      }

      const scheduledFor = (row.nextRunAt ?? now).toISOString();
      const dispatchId = `schedule:${row.id}:${scheduledFor}`;
      await tx.insert(workflowRun).values({
        workflowId: row.workflowId,
        userId: row.userId,
        triggerType: "schedule",
        status: "pending",
        dryRun: false,
        initialData: {
          schedule: {
            cronExpression: row.cronExpression,
            timezone: row.timezone,
            nodeId: row.nodeId,
            scheduledFor,
            triggeredAt: now.toISOString(),
            dispatchId,
          },
        },
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
      });
      await tx
        .update(workflowSchedule)
        .set({ nextRunAt, lastRunAt: now, updatedAt: now })
        .where(eq(workflowSchedule.id, row.id));
      claimedCount++;
    }
    return { claimedCount, disabledCount };
  });

  const dispatchId = sql<string>`${workflowRun.initialData} #>> '{schedule,dispatchId}'`;
  const deliveries = await db
    .select({
      runId: workflowRun.id,
      workflowId: workflowRun.workflowId,
      userId: workflowRun.userId,
      dispatchId,
    })
    .from(workflowRun)
    .where(
      and(
        eq(workflowRun.triggerType, "schedule"),
        eq(workflowRun.status, "pending"),
        sql`${dispatchId} is not null`,
      ),
    )
    .orderBy(workflowRun.updatedAt, workflowRun.createdAt)
    .limit(SCHEDULE_DISPATCH_BATCH_LIMIT);

  let dispatchedCount = 0;
  let failedCount = 0;
  for (
    let offset = 0;
    offset < deliveries.length;
    offset += SCHEDULE_DISPATCH_CONCURRENCY
  ) {
    const batch = deliveries.slice(
      offset,
      offset + SCHEDULE_DISPATCH_CONCURRENCY,
    );
    const results = await Promise.allSettled(
      batch.map(async (item) => {
        // Move attempted deliveries behind untried rows even when the send fails.
        await db
          .update(workflowRun)
          .set({ updatedAt: now })
          .where(eq(workflowRun.id, item.runId));
        await inngest.send({
          id: item.dispatchId,
          name: "workflows/execute.run",
          data: {
            runId: item.runId,
            workflowId: item.workflowId,
            userId: item.userId,
          },
        });
        // If acknowledgement persistence fails, the next tick resends the same
        // event ID. The workflow worker also refuses already-terminal runs.
        await db
          .update(workflowRun)
          .set({
            initialData: sql`${workflowRun.initialData} #- '{schedule,dispatchId}'`,
          })
          .where(eq(workflowRun.id, item.runId));
      }),
    );
    for (let index = 0; index < results.length; index++) {
      if (results[index].status === "fulfilled") {
        dispatchedCount++;
      } else {
        failedCount++;
        log.warn("Scheduled workflow delivery unconfirmed for run {runId}", {
          runId: batch[index].runId,
        });
      }
    }
  }

  return {
    claimedCount,
    dispatchedCount,
    disabledCount,
    failedCount,
  };
}

/**
 * Static per-minute Inngest cron ticker that dispatches due user-configured workflow schedules.
 */
export const dispatchScheduledWorkflows = inngest.createFunction(
  {
    id: "dispatch-scheduled-workflows",
    triggers: [{ cron: "* * * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    return step.run("dispatch-due-workflow-schedules", () =>
      runDispatchScheduledWorkflows(),
    );
  },
);
