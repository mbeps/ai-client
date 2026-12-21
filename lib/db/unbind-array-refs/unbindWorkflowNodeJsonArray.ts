import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import { and, eq, inArray } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { UpdateTx } from "@/lib/db/unbind-array-refs/types/update-tx";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";

/**
 * Removes `ids` from a JSONB array property inside `workflow_node.data`
 * for all workflows owned by `userId`.
 */
export async function unbindWorkflowNodeJsonArray(
  tx: UpdateTx,
  userId: string,
  jsonKey: "subagentIds" | "knowledgeBaseIds" | "skillIds",
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const pgArray = toSqlTextArray(ids);
  const pathLiteral = `{${jsonKey}}`;

  await tx
    .update(workflowNode)
    .set({
      data: sql`CASE WHEN jsonb_typeof(${workflowNode.data}->${jsonKey}) = 'array' THEN jsonb_set(${workflowNode.data}, ${pathLiteral}::text[], COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(${workflowNode.data}->${jsonKey}) AS elem WHERE NOT (elem = ANY(${pgArray}))), '[]'::jsonb)) ELSE ${workflowNode.data} END`,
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
        sql`jsonb_typeof(${workflowNode.data}->${jsonKey}) = 'array'`,
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(${workflowNode.data}->${jsonKey}) = 'array' THEN ${workflowNode.data}->${jsonKey} ELSE '[]'::jsonb END) AS elem WHERE elem = ANY(${pgArray}))`,
      ),
    );
}
