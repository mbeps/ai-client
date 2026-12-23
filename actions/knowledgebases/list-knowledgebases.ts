"use server";

import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";
import type { Result } from "@/types/result";

/**
 * KB record with denormalized documentCount and storageBytes computed via SQL aggregation (no N+1).
 *
 * @typedef {Object} KnowledgebaseWithCount
 * @property {KnowledgebaseRow} - All base KB fields
 * @property {number} documentCount - Total documents in KB
 * @property {number} storageBytes - Total size in bytes across all documents in KB
 */
export type KnowledgebaseWithCount = KnowledgebaseRow & {
  documentCount: number;
  storageBytes: number;
};

/**
 * Lists user KBs with document counts and total storage usage (newest first).
 * Uses a single LEFT JOIN + GROUP BY pass to avoid N+1 queries and double scans of kb_document.
 *
 * @async
 * @returns Result containing KBs with counts and storageBytes ordered by updatedAt DESC
 * @author Maruf Bepary
 */
export const listKnowledgebases = defineAction(
  async (): Promise<Result<KnowledgebaseWithCount[], CommonError>> => {
    const session = await requireSession();

    const rows = await db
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
      .where(eq(knowledgebase.userId, session.user.id))
      .groupBy(knowledgebase.id)
      .orderBy(desc(knowledgebase.updatedAt));

    return ok(rows);
  },
);
