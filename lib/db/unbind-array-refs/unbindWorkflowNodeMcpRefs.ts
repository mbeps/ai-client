import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import { and, eq, inArray } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { UpdateTx } from "@/lib/db/unbind-array-refs/types/update-tx";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";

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
