"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { KB_CONFIG } from "@/config/knowledgebase";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/array-overlaps-sql";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/remove-ids-from-array-sql";
import { unbindWorkflowNodeJsonArray } from "@/lib/db/unbind-array-refs/unbind-workflow-node-json-array";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import { deletePointsByKbIds } from "@/lib/rag/qdrant/delete-points-by-kb-ids";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteObjects } from "@/lib/storage/delete-object";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "knowledgebase"]);

/**
 * Deletes one or more knowledge bases owned by the authenticated user.
 * Fetches document S3 keys inside the transaction BEFORE deletion (documents cascade-delete with the KB),
 * atomically deletes the KB rows and unbinds agent/workflow array references
 * in one transaction, then best-effort removes Qdrant points and S3 objects.
 *
 * @param idOrIds - UUID or array of UUIDs of the knowledge bases to delete; must be owned by the authenticated user.
 * @returns Result with the number of knowledge bases successfully deleted.
 * @author Maruf Bepary
 */
export const deleteKnowledgebase = defineAction(
  async (
    idOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];

    if (ids.length === 0) return ok({ deletedCount: 0 });

    const parsedIds = z
      .array(idField)
      .max(
        KB_CONFIG.MAX_DELETE_BATCH_SIZE,
        `Cannot delete more than ${KB_CONFIG.MAX_DELETE_BATCH_SIZE} knowledge bases at once`,
      )
      .safeParse(ids);
    if (!parsedIds.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsedIds.error.issues[0].message,
      });
    }

    const ownedRows = await db
      .select({ id: knowledgebase.id })
      .from(knowledgebase)
      .where(
        and(
          inArray(knowledgebase.id, ids),
          eq(knowledgebase.userId, session.user.id),
        ),
      );
    const ownedIds = ownedRows.map((r) => r.id);

    if (ownedIds.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const cancelEvents = ownedIds.map((kbId) => ({
      name: "knowledgebase/reindex.cancel" as const,
      data: { kbId },
    }));
    await inngest
      .send(cancelEvents.length === 1 ? cancelEvents[0] : cancelEvents)
      .catch((err) => {
        log.warn(
          "Failed to emit reindex cancel event(s) (ids: {ids}): {error}",
          {
            ids: ownedIds,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      });

    const { deletedIds, s3Keys } = await db.transaction(async (tx) => {
      // Fetch keys inside tx before the DB delete — kb_document rows cascade away with the KB.
      const docs = await tx
        .select({ s3Key: kbDocument.s3Key, mimeType: kbDocument.mimeType })
        .from(kbDocument)
        .where(
          and(
            inArray(kbDocument.kbId, ownedIds),
            eq(kbDocument.userId, session.user.id),
          ),
        );

      const deletedRows = await tx
        .delete(knowledgebase)
        .where(whereOwner(knowledgebase, ownedIds, session.user.id))
        .returning({ id: knowledgebase.id });

      if (deletedRows.length === 0) {
        return { deletedIds: [] as string[], s3Keys: [] as string[] };
      }

      const idsToUnbind = deletedRows.map((r) => r.id);

      await Promise.all([
        tx
          .update(agent)
          .set({
            knowledgebaseIds: removeIdsFromArraySql(
              agent.knowledgebaseIds,
              idsToUnbind,
            ),
          })
          .where(
            and(
              eq(agent.userId, session.user.id),
              arrayOverlapsSql(agent.knowledgebaseIds, idsToUnbind),
            ),
          ),
        tx
          .update(workflow)
          .set({
            knowledgeBaseIds: removeIdsFromArraySql(
              workflow.knowledgeBaseIds,
              idsToUnbind,
            ),
          })
          .where(
            and(
              eq(workflow.userId, session.user.id),
              arrayOverlapsSql(workflow.knowledgeBaseIds, idsToUnbind),
            ),
          ),
        unbindWorkflowNodeJsonArray(
          tx,
          session.user.id,
          "knowledgeBaseIds",
          idsToUnbind,
        ),
      ]);

      return {
        deletedIds: idsToUnbind,
        s3Keys: docs.flatMap((d) =>
          d.mimeType === "application/pdf"
            ? [d.s3Key, getExtractedSidecarKey(d.s3Key)]
            : [d.s3Key],
        ),
      };
    });

    if (deletedIds.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    try {
      await deletePointsByKbIds(deletedIds);
    } catch (err) {
      log.warn(
        "Failed to delete Qdrant points for deleted knowledgebase(s) (ids: {ids})",
        {
          ids: deletedIds,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }

    await deleteObjects(s3Keys);

    return ok({ deletedCount: deletedIds.length });
  },
  { allowWhenStorageFull: true },
);
