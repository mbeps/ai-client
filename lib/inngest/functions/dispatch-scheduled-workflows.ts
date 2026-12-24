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
  isGlobalStorageFull,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { computeNextRunAt } from "@/lib/workflows/schedule-cron";

const log = getLogger(["app", "inngest", "dispatch-scheduled-workflows"]);

// ponytail: caps each minute tick at 50 due schedules; raise or shard if bursts exceed 50/min
const SCHEDULE_DISPATCH_BATCH_LIMIT = 50;

interface ClaimedSchedule {
  id: string;
  workflowId: string;
  nodeId: string;
  userId: string;
  cronExpression: string;
  timezone: string;
  scheduledFor: string;
}

async function markRunFailed(
  item: ClaimedSchedule,
  runId: string,
  errorMessage: string,
): Promise<void> {
  try {
    await db
      .update(workflowRun)
      .set({
        status: "failed",
        errorMessage,
        updatedAt: sql`NOW()`,
      })
      .where(eq(workflowRun.id, runId));
  } catch (updateError) {
    log.error("Failed to mark scheduled workflow run as failed", {
      scheduleId: item.id,
      workflowId: item.workflowId,
      runId,
      error:
        updateError instanceof Error
          ? updateError.message
          : String(updateError),
    });
  }
}

/**
 * Claims due enabled `workflow_schedule` rows atomically with `FOR UPDATE SKIP LOCKED`,
 * advances `nextRunAt` before releasing locks, inserts `workflow_run` rows with
 * `triggerType: "schedule"`, and emits `workflows/execute.run` with minute-scoped idempotency.
 */
export async function runDispatchScheduledWorkflows(
  now: Date = new Date(),
): Promise<{
  claimedCount: number;
  dispatchedCount: number;
  disabledCount: number;
  failedCount: number;
}> {
  // Overdue schedules intentionally stay queued without advancing nextRunAt
  // so they catch up once storage drops below MAX_STORAGE_MB.
  if (await isGlobalStorageFull()) {
    log.warn("Skipping scheduled workflow dispatch: {reason}", {
      reason: STORAGE_LIMIT_MESSAGE,
    });
    return {
      claimedCount: 0,
      dispatchedCount: 0,
      disabledCount: 0,
      failedCount: 0,
    };
  }

  const claimed: ClaimedSchedule[] = [];
  let disabledCount = 0;

  await db.transaction(async (tx) => {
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
      .where(
        and(
          eq(workflowSchedule.enabled, true),
          lte(workflowSchedule.nextRunAt, now),
        ),
      )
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

      await tx
        .update(workflowSchedule)
        .set({ nextRunAt, lastRunAt: now, updatedAt: now })
        .where(eq(workflowSchedule.id, row.id));

      claimed.push({
        id: row.id,
        workflowId: row.workflowId,
        nodeId: row.nodeId,
        userId: row.userId,
        cronExpression: row.cronExpression,
        timezone: row.timezone,
        scheduledFor: (row.nextRunAt ?? now).toISOString(),
      });
    }
  });

  let dispatchedCount = 0;
  let failedCount = 0;
  const triggeredAt = now.toISOString();
  const slotEpochMinute = Math.floor(now.getTime() / 60_000);

  for (const item of claimed) {
    let runId: string | undefined;
    try {
      const [insertedRun] = await db
        .insert(workflowRun)
        .values({
          workflowId: item.workflowId,
          userId: item.userId,
          triggerType: "schedule",
          status: "pending",
          dryRun: false,
          initialData: {
            schedule: {
              cronExpression: item.cronExpression,
              timezone: item.timezone,
              nodeId: item.nodeId,
              scheduledFor: item.scheduledFor,
              triggeredAt,
            },
          },
          nodeStates: {},
          contextData: {},
          inputAttachmentIds: [],
          outputAttachmentIds: [],
        })
        .returning({ id: workflowRun.id });

      runId = insertedRun.id;

      await inngest.send({
        id: `schedule:${item.id}:${slotEpochMinute}`,
        name: "workflows/execute.run",
        data: {
          runId,
          workflowId: item.workflowId,
          userId: item.userId,
        },
      });

      dispatchedCount += 1;
    } catch (error) {
      failedCount += 1;
      const errorMessage =
        error instanceof Error ? error.message : "Failed to dispatch schedule";
      log.error("Failed to dispatch scheduled workflow run", {
        scheduleId: item.id,
        workflowId: item.workflowId,
        runId,
        error: errorMessage,
      });
      if (runId) {
        await markRunFailed(item, runId, errorMessage);
      }
    }
  }

  return {
    claimedCount: claimed.length,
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
