"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { requireAccess } from "@/lib/permissions/require-access";
import { createInitialIngestSteps } from "@/lib/rag/ingest-steps";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Validates document ID payload for initiating document ingestion.
 *
 * @author Maruf Bepary
 */
const ingestKbDocumentSchema = z.object({
  documentId: z.uuid("Invalid document ID format"),
});

/**
 * Next.js Server Action to trigger the ingestion process (extraction, chunking, embedding) for a document.
 * Returns a Result object indicating dispatch success or failure error message.
 *
 * @param documentId - UUID of the uploaded document to ingest
 * @returns Result resolving when ingestion background job is queued
 * @author Maruf Bepary
 */
export const ingestKbDocument = defineAction(
  async (documentId: string): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    const { allowed, retryAfterSeconds } = checkRateLimit(
      `kb-ingest:${session.user.id}`,
      env.RATE_LIMIT_UPLOAD_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }

    // 1. Validate Input
    const validation = ingestKbDocumentSchema.safeParse({ documentId });
    if (!validation.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: validation.error.issues[0].message,
      });
    }
    const validatedId = validation.data.documentId;

    // 2. Lookup document & authorize against its parent KB
    const [doc] = await db
      .select({
        id: kbDocument.id,
        kbId: kbDocument.kbId,
        status: kbDocument.status,
        statusMessage: kbDocument.statusMessage,
        ingestSteps: kbDocument.ingestSteps,
      })
      .from(kbDocument)
      .where(eq(kbDocument.id, validatedId));

    if (!doc) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Document not found or access denied",
      });
    }

    const kbAccess = await requireAccess(
      session.user.id,
      "knowledgebase",
      doc.kbId,
      "update",
    );
    if (!kbAccess.ok) {
      return kbAccess;
    }

    // 3. Execution via Inngest background job (runs under the KB owner for embedding & quota)
    await db
      .update(kbDocument)
      .set({
        status: "processing",
        statusMessage: null,
        ingestSteps: createInitialIngestSteps({
          uploading: { status: "completed" },
          extracting: { status: "loading" },
        }),
      })
      .where(eq(kbDocument.id, validatedId));

    try {
      await inngest.send({
        name: "knowledgebase/document.ingest",
        data: {
          documentId: validatedId,
          userId: kbAccess.value.ownerId,
          kbId: doc.kbId,
        },
      });
    } catch (error) {
      await db
        .update(kbDocument)
        .set({
          status: doc.status,
          statusMessage: doc.statusMessage,
          ingestSteps: doc.ingestSteps,
          updatedAt: new Date(),
        })
        .where(eq(kbDocument.id, validatedId));
      throw error;
    }

    return ok(undefined);
  },
);
