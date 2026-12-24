"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { getPresignedUrl } from "@/lib/storage/get-presigned-url";
import { storageItemRefSchema } from "@/schemas/settings/storage";
import type { StorageItemDownloadUrl } from "@/types/actions/settings/get-storage-item-url";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { StorageItemRef } from "@/types/schemas/settings/storage";

/**
 * Generates a short-lived presigned download URL for a user-owned attachment
 * or knowledge base document. Always forces attachment disposition via `getPresignedUrl`.
 */
export const getStorageItemUrl = defineAction(
  async (
    input: StorageItemRef,
  ): Promise<Result<StorageItemDownloadUrl, CommonError>> => {
    const session = await requireSession();
    const validated = storageItemRefSchema.parse(input);
    const userId = session.user.id;

    if (validated.kind === "attachment") {
      const [row] = await db
        .select({ name: attachment.name, key: attachment.key })
        .from(attachment)
        .where(
          and(eq(attachment.id, validated.id), eq(attachment.userId, userId)),
        );

      if (!row) {
        return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
      }

      const url = await getPresignedUrl(row.key, undefined, row.name);
      return ok({ url, name: row.name });
    }

    const [doc] = await db
      .select({ name: kbDocument.name, s3Key: kbDocument.s3Key })
      .from(kbDocument)
      .where(
        and(eq(kbDocument.id, validated.id), eq(kbDocument.userId, userId)),
      );

    if (!doc) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    const url = await getPresignedUrl(doc.s3Key, undefined, doc.name);
    return ok({ url, name: doc.name });
  },
  { allowWhenStorageFull: true },
);
