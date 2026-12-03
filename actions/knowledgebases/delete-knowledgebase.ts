"use server";

import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { deleteEntityFactory } from "@/lib/factories/delete-entity-factory";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { deletePointsByKbIds } from "@/lib/rag/qdrant-client";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "knowledgebase"]);

/**
 * Shared entity deletion factory configured for the knowledgebase table.
 *
 * @author Maruf Bepary
 */
const deleteKbRow = deleteEntityFactory({ table: knowledgebase });

/**
 * Deletes one or more knowledge bases owned by the authenticated user.
 * Fetches document S3 keys BEFORE deletion (documents cascade-delete with the KB),
 * deletes the KB row via the shared factory (ownership enforced), then best-effort
 * removes each S3 object — S3 failures are logged but do not fail the delete
 * (orphaned objects are acceptable; blocking the user is not).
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

    // Fetch keys before the DB delete — kb_document rows cascade away with the KB.
    const docs = await db
      .select({ s3Key: kbDocument.s3Key })
      .from(kbDocument)
      .where(
        and(
          inArray(kbDocument.kbId, ownedIds),
          eq(kbDocument.userId, session.user.id),
        ),
      );

    const cancelEvents = ownedIds.map((kbId) => ({
      name: "knowledgebase/reindex.cancel" as const,
      data: { kbId },
    }));
    await inngest.send(
      cancelEvents.length === 1 ? cancelEvents[0] : cancelEvents,
    );

    const result = await deleteKbRow(ownedIds);
    if (!result.ok) {
      return result;
    }

    await db
      .update(project)
      .set({ knowledgebaseId: null, updatedAt: new Date() })
      .where(
        and(
          eq(project.userId, session.user.id),
          inArray(project.knowledgebaseId, ownedIds),
        ),
      );

    try {
      await deletePointsByKbIds(ownedIds);
    } catch (err) {
      log.warn(
        "Failed to delete Qdrant points for deleted knowledgebase(s) (ids: {ids})",
        {
          ids: ownedIds,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }

    // ponytail: sequential best-effort S3 cleanup; ceiling is slow deletes for
    // huge KBs — upgrade path is batch DeleteObjectsCommand if that matters.
    for (const doc of docs) {
      try {
        await s3Client.send(
          new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: doc.s3Key }),
        );
      } catch (err) {
        log.warn(
          "Failed to delete S3 object for deleted knowledgebase (key: {key})",
          {
            key: doc.s3Key,
            error: err instanceof Error ? err.message : String(err),
            userId: session.user.id,
          },
        );
      }
    }

    return result;
  },
);
