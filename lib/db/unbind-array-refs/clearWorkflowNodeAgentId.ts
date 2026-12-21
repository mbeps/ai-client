import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import { and, eq, inArray } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { UpdateTx } from "@/lib/db/unbind-array-refs/types/update-tx";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";

/**
 * Clears `data.agentId` from `ai_step` workflow nodes referencing deleted agents.
 */
export async function clearWorkflowNodeAgentId(
  tx: UpdateTx,
  userId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const pgArray = toSqlTextArray(ids);

  await tx
    .update(workflowNode)
    .set({
      data: sql`${workflowNode.data} - 'agentId'`,
    })
    .where(
      and(
        inArray(
          workflowNode.workflowId,
          tx
            .select({ id: workflow.id })
            .from(workflow)
            .where(eq(workflow.userId, userId)),
        ),
        eq(workflowNode.type, "ai_step"),
        sql`${workflowNode.data}->>'agentId' = ANY(${pgArray})`,
      ),
    );
}
