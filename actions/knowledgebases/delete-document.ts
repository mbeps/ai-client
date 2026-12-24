"use server";

import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { cleanupDeletedKbDocuments } from "@/lib/storage/delete-kb-documents";
import { deleteDocumentSchema } from "@/schemas/knowledgebase/knowledgebase";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "knowledgebases"]);

/**
 * Deletes a document from a knowledge base.
 * Validates document and knowledge base ownership before deletion.
 * Deletes the database row first, then runs `cleanupDeletedKbDocuments` to sync
 * `indexStatus` for `pending`/`processing` documents, emit a cancel event, and
 * remove S3 objects, OCR sidecars, and Qdrant vectors. If downstream cleanup
 * fails, the document row is already gone so the knowledge base record stays
 * consistent.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param data - Object containing kbId and documentId of the document to delete
 * @returns Result resolving when document row and underlying S3 object are removed
 * @author Maruf Bepary
 */
export const deleteDocument = defineAction(
  async (
    data: z.infer<typeof deleteDocumentSchema>,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    const validated = deleteDocumentSchema.parse(data);

    const [doc] = await db
      .select()
      .from(kbDocument)
      .where(
        and(
          eq(kbDocument.id, validated.documentId),
          eq(kbDocument.userId, session.user.id),
        ),
      );

    if (!doc) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    await db
      .delete(kbDocument)
      .where(
        and(
          eq(kbDocument.id, validated.documentId),
          eq(kbDocument.userId, session.user.id),
        ),
      );

    await cleanupDeletedKbDocuments([doc]);

    log.info(
      "Deleted knowledge base document (documentId: {documentId}, kbId: {kbId})",
      {
        documentId: validated.documentId,
        kbId: doc.kbId,
      },
    );

    return ok(undefined);
  },
  { allowWhenStorageFull: true },
);
