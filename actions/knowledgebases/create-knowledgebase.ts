"use server";

import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { toAppError } from "@/lib/error/to-app-error";
import { defineAction } from "@/lib/factories/define-action";
import { resolveEmbeddingProvider } from "@/lib/providers/resolve-embedding-provider";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { createKnowledgebaseSchema } from "@/schemas/knowledgebase/knowledgebase";
import type { AppError } from "@/types/error/app-error";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";
import type { Result } from "@/types/result";

/**
 * Creates a new knowledge base for the authenticated user.
 * Verifies embedding configuration before creating the record when RAG_MODE requires embeddings.
 *
 * @param data - Knowledge base configuration (name required, description optional).
 * @returns Result wrapping the newly created knowledge base record.
 */
export const createKnowledgebase = defineAction(
  async (
    data: z.infer<typeof createKnowledgebaseSchema>,
  ): Promise<Result<KnowledgebaseRow, AppError>> => {
    const session = await requireSession();

    const validated = createKnowledgebaseSchema.parse(data);

    if (env.RAG_MODE !== "file_read") {
      try {
        await resolveEmbeddingProvider(session.user.id);
      } catch (err) {
        unstable_rethrow(err);
        if (err instanceof AppException) {
          return fail(err.error);
        }
        return fail(toAppError(err));
      }
    }

    const [row] = (await db
      .insert(knowledgebase)
      .values({
        name: validated.name,
        description: validated.description ?? null,
        userId: session.user.id,
        indexStatus: "ready",
        lastIndexedAt: null,
      })
      .returning()) as KnowledgebaseRow[];

    return ok(row);
  },
);
