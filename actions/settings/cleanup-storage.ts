"use server";

import { and, eq, isNull, lt } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { ok } from "@/lib/result/ok";
import { cleanupDeletedKbDocuments } from "@/lib/storage/delete-kb-documents";
import { STALE_UNLINKED_MAX_AGE_MS } from "@/lib/storage/storage-helpers";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import { cleanupStorageSchema } from "@/schemas/settings/storage";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { CleanupStorageInput } from "@/types/schemas/settings/storage";
import type { StorageDeleteResult } from "@/types/settings/storage-stats";

const log = getLogger(["app", "actions", "storage"]);

/**
 * Runs a user-scoped quick cleanup action from `/settings/storage`:
 * - `stale_unlinked`: removes unlinked attachments older than 24 hours (preserving
 *   any in-flight staged uploads) and sweeps unreferenced S3 keys.
 * - `failed_kb_docs`: removes `kb_document` rows in `failed` status and cleans
 *   up their S3 objects, sidecars, and Qdrant vectors.
 */
export const cleanupStorage = defineAction(
  async (
    input: CleanupStorageInput,
  ): Promise<Result<StorageDeleteResult, CommonError>> => {
    const session = await requireSession();
    const validated = cleanupStorageSchema.parse(input);
    const userId = session.user.id;

    if (validated.target === "stale_unlinked") {
      const cutoff = new Date(Date.now() - STALE_UNLINKED_MAX_AGE_MS);
      const deleted = await db
        .delete(attachment)
        .where(
          and(
            eq(attachment.userId, userId),
            isNull(attachment.messageId),
            isNull(attachment.workflowRunId),
            lt(attachment.createdAt, cutoff),
          ),
        )
        .returning({ key: attachment.key, size: attachment.size });

      if (deleted.length > 0) {
        await sweepOrphanedAttachmentKeys(deleted.map((row) => row.key));
      }

      const freedBytes = deleted.reduce(
        (sum, row) => sum + Math.max(0, row.size),
        0,
      );
      log.info("Cleaned stale unlinked attachments (count: {count})", {
        count: deleted.length,
      });

      return ok({ deletedCount: deleted.length, freedBytes });
    }

    const deletedDocs = await db
      .delete(kbDocument)
      .where(
        and(eq(kbDocument.userId, userId), eq(kbDocument.status, "failed")),
      )
      .returning({
        id: kbDocument.id,
        kbId: kbDocument.kbId,
        s3Key: kbDocument.s3Key,
        mimeType: kbDocument.mimeType,
        status: kbDocument.status,
        size: kbDocument.size,
      });

    if (deletedDocs.length > 0) {
      await cleanupDeletedKbDocuments(deletedDocs);
    }

    const freedBytes = deletedDocs.reduce(
      (sum, row) => sum + Math.max(0, row.size),
      0,
    );
    log.info("Cleaned failed KB documents (count: {count})", {
      count: deletedDocs.length,
    });

    return ok({ deletedCount: deletedDocs.length, freedBytes });
  },
  { allowWhenStorageFull: true },
);
