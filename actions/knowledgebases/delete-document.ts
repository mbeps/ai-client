"use server";

import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { syncKnowledgebaseIndexStatus } from "@/lib/rag/ingest";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteObject } from "@/lib/storage/delete-object";
import { deleteDocumentSchema } from "@/schemas/knowledgebase/knowledgebase";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "knowledgebases"]);

/**
 * Deletes a document from a knowledge base.
 * Validates document and knowledge base ownership before deletion.
 * Deletes the database row first, then removes the S3 object. If the S3
 * deletion fails, the document row is already gone — the S3 object becomes
 * orphaned but the knowledge base record stays consistent.
 * Does not change `indexStatus`; re-indexing is handled elsewhere.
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

    if (doc.status === "pending" || doc.status === "processing") {
      await syncKnowledgebaseIndexStatus(doc.kbId);
    }

    await inngest
      .send({
        name: "knowledgebase/document.cancel",
        data: { documentId: validated.documentId },
      })
      .catch((err) => {
        log.warn(
          "Failed to emit document cancel event (documentId: {documentId})",
          {
            documentId: validated.documentId,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      });

    try {
      await deleteObject(doc.s3Key);
    } catch (err) {
      log.warn(
        "Failed to delete S3 object for deleted document (documentId: {documentId}, key: {key})",
        {
          documentId: validated.documentId,
          key: doc.s3Key,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }

    if (doc.mimeType === "application/pdf") {
      const sidecarKey = getExtractedSidecarKey(doc.s3Key);
      try {
        await deleteObject(sidecarKey);
      } catch (err) {
        log.warn(
          "Failed to delete OCR sidecar object for deleted document (documentId: {documentId}, key: {key})",
          {
            documentId: validated.documentId,
            key: sidecarKey,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      }
    }

    try {
      await deletePointsByDocumentId(validated.documentId);
    } catch (err) {
      log.warn(
        "Failed to delete Qdrant points for deleted document (documentId: {documentId})",
        {
          documentId: validated.documentId,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }

    log.info(
      "Deleted knowledge base document (documentId: {documentId}, kbId: {kbId})",
      {
        documentId: validated.documentId,
        kbId: doc.kbId,
      },
    );

    return ok(undefined);
  },
);
