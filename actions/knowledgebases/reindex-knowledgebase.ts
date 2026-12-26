"use server";

import { and, eq } from "drizzle-orm";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Re-indexes KB documents sequentially after validating ownership. Updates embeddings from S3 files.
 * Locks the KB row inside a transaction, checks for in-flight processing docs, marks KB as indexing,
 * and dispatches the durable Inngest re-index workflow.
 *
 * @async
 * @param kbId - Knowledge base UUID to re-index
 * @returns Result containing re-indexing summary with processed and failed counts
 * @author Maruf Bepary
 */
export const reindexKnowledgebase = defineAction(
  async (
    kbId: string,
  ): Promise<
    Result<{ processedCount: number; failedCount: number }, CommonError>
  > => {
    const idParsed = idField.safeParse(kbId);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid knowledge base ID",
      });
    }

    const session = await requireSession();
    const { allowed, retryAfterSeconds } = checkRateLimit(
      `kb-reindex:${session.user.id}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }

    // 1. Lock KB, verify ownership & in-flight docs, and mark indexing atomically
    const txResult = await db.transaction(async (tx) => {
      const [kb] = await tx
        .select({
          id: knowledgebase.id,
          indexStatus: knowledgebase.indexStatus,
        })
        .from(knowledgebase)
        .where(
          and(
            eq(knowledgebase.id, kbId),
            eq(knowledgebase.userId, session.user.id),
          ),
        )
        .for("update");

      if (!kb) {
        return { kind: "not_found" as const };
      }

      const processingDocs = await tx
        .select({ id: kbDocument.id })
        .from(kbDocument)
        .where(
          and(eq(kbDocument.kbId, kbId), eq(kbDocument.status, "processing")),
        )
        .limit(1);

      if (processingDocs.length > 0) {
        return { kind: "conflict" as const };
      }

      await tx
        .update(knowledgebase)
        .set({
          indexStatus: "indexing",
          lastIndexedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(knowledgebase.id, kbId));

      const docs = await tx
        .select({ id: kbDocument.id })
        .from(kbDocument)
        .where(eq(kbDocument.kbId, kbId));

      return {
        kind: "ready" as const,
        priorIndexStatus: kb.indexStatus,
        docCount: docs.length,
      };
    });

    if (txResult.kind === "not_found") {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }
    if (txResult.kind === "conflict") {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "Cannot reindex while documents are currently being processed",
      });
    }

    // 2. Dispatch durable re-index background job to Inngest
    try {
      await inngest.send({
        name: "knowledgebase/reindex",
        data: { kbId, userId: session.user.id },
      });
    } catch (error) {
      await db
        .update(knowledgebase)
        .set({
          indexStatus: txResult.priorIndexStatus ?? "ready",
          updatedAt: new Date(),
        })
        .where(eq(knowledgebase.id, kbId));
      throw error;
    }

    return ok({ processedCount: txResult.docCount, failedCount: 0 });
  },
);
