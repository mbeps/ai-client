import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";

type UpdateTx = Pick<typeof db, "update" | "select">;

/**
 * Builds a bound `ARRAY[...]::text[]` SQL expression for safe Postgres array
 * membership and overlap operations across Drizzle and node-postgres.
 */
export function toSqlTextArray(ids: readonly string[]) {
  if (ids.length === 0) {
    return sql`'{}'::text[]`;
  }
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

/**
 * Strips tool entries whose `split_part(x, ':', 1)` matches any ID in `serverIds`
 * from a nullable `tools` `text[]` column, preserving `NULL` tri-state semantics.
 */
export async function unbindToolPrefixesFromArrayColumn(
  tx: UpdateTx,
  table: PgTable & { tools: AnyPgColumn; userId: AnyPgColumn },
  serverIds: string[],
  userId?: string,
): Promise<void> {
  if (serverIds.length === 0) return;
  const pgArray = toSqlTextArray(serverIds);
  const conditions = [
    isNotNull(table.tools),
    sql`EXISTS (SELECT 1 FROM unnest(${table.tools}) AS x WHERE split_part(x, ':', 1) = ANY(${pgArray}))`,
  ];
  if (userId) {
    conditions.push(eq(table.userId, userId));
  }

  await tx
    .update(table)
    .set({
      tools: sql`ARRAY(SELECT x FROM unnest(${table.tools}) AS x WHERE NOT (split_part(x, ':', 1) = ANY(${pgArray})))`,
    })
    .where(and(...conditions));
}

/**
 * Strips deleted or uninstalled MCP server references from `workflow_node.data`
 * (`mcpServerIds` and `toolIds` arrays), optionally scoped to `userId`.
 */
export async function unbindWorkflowNodeMcpRefs(
  tx: UpdateTx,
  serverIds: string[],
  userId?: string,
): Promise<void> {
  if (serverIds.length === 0) return;
  const pgArray = toSqlTextArray(serverIds);
  const scopeConditions = userId
    ? [
        inArray(
          workflowNode.workflowId,
          tx
            .select({ id: workflow.id })
            .from(workflow)
            .where(eq(workflow.userId, userId)),
        ),
      ]
    : [];

  await tx
    .update(workflowNode)
    .set({
      data: sql`CASE WHEN jsonb_typeof(${workflowNode.data}->'mcpServerIds') = 'array' THEN jsonb_set(${workflowNode.data}, '{mcpServerIds}'::text[], COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(${workflowNode.data}->'mcpServerIds') AS elem WHERE NOT (elem = ANY(${pgArray}))), '[]'::jsonb)) ELSE ${workflowNode.data} END`,
    })
    .where(
      and(
        ...scopeConditions,
        sql`jsonb_typeof(${workflowNode.data}->'mcpServerIds') = 'array'`,
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(${workflowNode.data}->'mcpServerIds') = 'array' THEN ${workflowNode.data}->'mcpServerIds' ELSE '[]'::jsonb END) AS elem WHERE elem = ANY(${pgArray}))`,
      ),
    );

  await tx
    .update(workflowNode)
    .set({
      data: sql`CASE WHEN jsonb_typeof(${workflowNode.data}->'toolIds') = 'array' THEN jsonb_set(${workflowNode.data}, '{toolIds}'::text[], COALESCE((SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(${workflowNode.data}->'toolIds') AS elem WHERE NOT (split_part(elem, ':', 1) = ANY(${pgArray}))), '[]'::jsonb)) ELSE ${workflowNode.data} END`,
    })
    .where(
      and(
        ...scopeConditions,
        sql`jsonb_typeof(${workflowNode.data}->'toolIds') = 'array'`,
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(${workflowNode.data}->'toolIds') = 'array' THEN ${workflowNode.data}->'toolIds' ELSE '[]'::jsonb END) AS elem WHERE split_part(elem, ':', 1) = ANY(${pgArray}))`,
      ),
    );
}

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
