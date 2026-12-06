import { and, eq, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { db } from "@/drizzle/db";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";

type UpdateTx = Pick<typeof db, "update" | "select">;

/**
 * Builds a bound `ARRAY[...]::text[]` SQL expression for safe Postgres array
 * membership and overlap operations across Drizzle and node-postgres.
 */
function toSqlTextArray(ids: string[]) {
  return sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;
}

/**
 * Builds a SQL expression that strips `ids` from a `text[]` column via `unnest`.
 */
export function removeIdsFromArraySql(column: AnyPgColumn, ids: string[]) {
  const pgArray = toSqlTextArray(ids);
  return sql`ARRAY(SELECT x FROM unnest(${column}) AS x WHERE x != ALL(${pgArray}))`;
}

/**
 * Builds a SQL predicate checking whether a `text[]` column overlaps `ids`.
 */
export function arrayOverlapsSql(column: AnyPgColumn, ids: string[]) {
  const pgArray = toSqlTextArray(ids);
  return sql`${column} && ${pgArray}`;
}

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
