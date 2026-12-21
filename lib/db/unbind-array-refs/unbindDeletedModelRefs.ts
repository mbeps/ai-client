import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import { and, eq, inArray } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { UpdateTx } from "@/lib/db/unbind-array-refs/types/update-tx";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";

/**
 * Unbinds deleted `ai_model` references (both row IDs and orphaned model slugs)
 * from `agent.model_id`, `workflow.model_id`, and `workflow_node.data->>'modelId'`.
 */
export async function unbindDeletedModelRefs(
  tx: UpdateTx,
  userId: string,
  deletedRows: Array<{ id: string; modelId: string }>,
): Promise<void> {
  if (deletedRows.length === 0) return;

  const uniqueSlugs = [...new Set(deletedRows.map((row) => row.modelId))];
  const survivingRows = await tx
    .select({ modelId: aiModel.modelId })
    .from(aiModel)
    .where(
      and(eq(aiModel.userId, userId), inArray(aiModel.modelId, uniqueSlugs)),
    );

  const stillPresent = new Set(survivingRows.map((row) => row.modelId));
  const orphanedRefs = [
    ...new Set([
      ...deletedRows.map((row) => row.id),
      ...uniqueSlugs.filter((slug) => !stillPresent.has(slug)),
    ]),
  ];

  await tx
    .update(agent)
    .set({ modelId: null })
    .where(and(eq(agent.userId, userId), inArray(agent.modelId, orphanedRefs)));

  await tx
    .update(workflow)
    .set({ modelId: null })
    .where(
      and(eq(workflow.userId, userId), inArray(workflow.modelId, orphanedRefs)),
    );

  const pgRefs = toSqlTextArray(orphanedRefs);
  await tx
    .update(workflowNode)
    .set({
      data: sql`${workflowNode.data} - 'modelId'`,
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
        sql`${workflowNode.data}->>'modelId' = ANY(${pgRefs})`,
      ),
    );
}
