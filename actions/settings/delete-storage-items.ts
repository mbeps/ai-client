"use server";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { ok } from "@/lib/result/ok";
import { cleanupDeletedKbDocuments } from "@/lib/storage/delete-kb-documents";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import { deleteStorageItemsSchema } from "@/schemas/settings/storage";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { DeleteStorageItemsInput } from "@/types/schemas/settings/storage";
import type { StorageDeleteResult } from "@/types/settings/storage-stats";

const log = getLogger(["app", "actions", "storage"]);

/**
 * Deletes one or more user-owned storage items (`attachment` and/or `kb_document`).
 * Enforces strict DB-first deletion scoped by `session.user.id`:
 * - Attachments use `sweepOrphanedAttachmentKeys` so cloned shared S3 keys survive.
 * - KB documents run `cleanupDeletedKbDocuments` (KB status sync, Inngest cancel,
 *   S3 + OCR sidecar removal, and Qdrant vector cleanup).
 */
export const deleteStorageItems = defineAction(
  async (
    input: DeleteStorageItemsInput,
  ): Promise<Result<StorageDeleteResult, CommonError>> => {
    const session = await requireSession();
    const validated = deleteStorageItemsSchema.parse(input);
    const userId = session.user.id;

    const attachmentIds = [
      ...new Set(
        validated.items
          .filter((item) => item.kind === "attachment")
          .map((item) => item.id),
      ),
    ];
    const kbDocumentIds = [
      ...new Set(
        validated.items
          .filter((item) => item.kind === "kb_document")
          .map((item) => item.id),
      ),
    ];

    const [deletedAttachments, deletedDocs] = await Promise.all([
      attachmentIds.length > 0
        ? db
            .delete(attachment)
            .where(
              and(
                inArray(attachment.id, attachmentIds),
                eq(attachment.userId, userId),
              ),
            )
            .returning({
              id: attachment.id,
              key: attachment.key,
              size: attachment.size,
            })
        : Promise.resolve([]),
      kbDocumentIds.length > 0
        ? db
            .delete(kbDocument)
            .where(
              and(
                inArray(kbDocument.id, kbDocumentIds),
                eq(kbDocument.userId, userId),
              ),
            )
            .returning({
              id: kbDocument.id,
              kbId: kbDocument.kbId,
              s3Key: kbDocument.s3Key,
              mimeType: kbDocument.mimeType,
              status: kbDocument.status,
              size: kbDocument.size,
            })
        : Promise.resolve([]),
    ]);

    if (deletedAttachments.length > 0) {
      await sweepOrphanedAttachmentKeys(
        deletedAttachments.map((row) => row.key),
      );
    }

    if (deletedDocs.length > 0) {
      await cleanupDeletedKbDocuments(deletedDocs);
    }

    const freedBytes =
      deletedAttachments.reduce((sum, row) => sum + Math.max(0, row.size), 0) +
      deletedDocs.reduce((sum, row) => sum + Math.max(0, row.size), 0);
    const deletedCount = deletedAttachments.length + deletedDocs.length;

    log.info("Deleted storage items (count: {count}, freedBytes: {bytes})", {
      count: deletedCount,
      bytes: freedBytes,
    });

    return ok({ deletedCount, freedBytes });
  },
  { allowWhenStorageFull: true },
);
