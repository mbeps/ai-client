"use server";

import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { ok } from "@/lib/result/ok";
import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Lists user and shared KBs with document counts and total storage usage (newest first).
 * Uses a single LEFT JOIN + GROUP BY pass to avoid N+1 queries and double scans of kb_document.
 *
 * @async
 * @returns Result containing KBs with counts, storageBytes, and optional `access` ordered by updatedAt DESC
 * @author Maruf Bepary
 */
export const listKnowledgebases = defineAction(
  async (): Promise<Result<KnowledgebaseWithCount[], CommonError>> => {
    const session = await requireSession();

    const [rows, sharedRows] = await Promise.all([
      db
        .select({
          id: knowledgebase.id,
          userId: knowledgebase.userId,
          name: knowledgebase.name,
          description: knowledgebase.description,
          metadataModelId: knowledgebase.metadataModelId,
          indexStatus: knowledgebase.indexStatus,
          lastIndexedAt: knowledgebase.lastIndexedAt,
          createdAt: knowledgebase.createdAt,
          updatedAt: knowledgebase.updatedAt,
          documentCount: sql<number>`COUNT(${kbDocument.id})::int`.mapWith(
            Number,
          ),
          // PostgreSQL SUM(integer) returns bigint; explicit cast keeps the type clear across drivers.
          storageBytes:
            sql<number>`COALESCE(SUM(${kbDocument.size}), 0)::bigint`.mapWith(
              Number,
            ),
        })
        .from(knowledgebase)
        .leftJoin(kbDocument, eq(kbDocument.kbId, knowledgebase.id))
        .where(accessibleWhere("knowledgebase", session.user.id, "read"))
        .groupBy(knowledgebase.id)
        .orderBy(desc(knowledgebase.updatedAt)),
      listSharedRows("knowledgebase", session.user.id),
    ]);

    const accessByKbId = new Map(
      sharedRows.map(({ entity, access }) => [entity.id, access]),
    );

    return ok(
      rows.map((row) => {
        const access = accessByKbId.get(row.id);
        return access ? { ...row, access } : row;
      }),
    );
  },
);
