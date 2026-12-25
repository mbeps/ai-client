"use server";

import { desc, eq } from "drizzle-orm";
import { KB_CONFIG } from "@/config/knowledgebase";
import { db } from "@/drizzle/db";
import { kbDocumentRelation } from "@/drizzle/schemas/kb-document-relation-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { Result } from "@/types/result";

/**
 * Lists KB documents (newest first) with status, chunk/token counts, metadata, and relation counts after validating ownership.
 *
 * Computes bidirectional relationship counts across `kbDocumentRelation` (both inbound and outbound edges)
 * for each document so the UI can surface graph connectivity badges directly in the document list.
 *
 * @async
 * @param kbId - Knowledge base UUID
 * @returns Result containing documents ordered by createdAt DESC with relationCount
 * @author Maruf Bepary
 */
export const listDocuments = defineAction(
  async (kbId: string): Promise<Result<KbDocumentRow[], CommonError>> => {
    const idParsed = idField.safeParse(kbId);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid knowledge base ID",
      });
    }

    const session = await requireSession();

    const kbRes = await requireAccess(
      session.user.id,
      "knowledgebase",
      kbId,
      "read",
    );
    if (!kbRes.ok) {
      return kbRes;
    }

    const [docs, relations] = await Promise.all([
      db
        .select()
        .from(kbDocument)
        .where(eq(kbDocument.kbId, kbId))
        .orderBy(desc(kbDocument.createdAt))
        .limit(KB_CONFIG.MAX_DOCS_PER_KB),
      db
        .select({
          sourceDocId: kbDocumentRelation.sourceDocId,
          targetDocId: kbDocumentRelation.targetDocId,
        })
        .from(kbDocumentRelation)
        .where(eq(kbDocumentRelation.kbId, kbId)),
    ]);

    const relationCounts = new Map<string, number>();
    for (const rel of relations) {
      relationCounts.set(
        rel.sourceDocId,
        (relationCounts.get(rel.sourceDocId) ?? 0) + 1,
      );
      relationCounts.set(
        rel.targetDocId,
        (relationCounts.get(rel.targetDocId) ?? 0) + 1,
      );
    }

    const docsWithRelationCount: KbDocumentRow[] = docs.map((doc) => ({
      ...doc,
      relationCount: relationCounts.get(doc.id) ?? 0,
    }));

    return ok(docsWithRelationCount);
  },
);
