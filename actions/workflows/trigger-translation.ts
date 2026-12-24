"use server";

import { eq } from "drizzle-orm";
import { ALLOWED_IMAGE_TYPES } from "@/config/attachments";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { workflowTranslation } from "@/drizzle/schemas/workflow-schema";
import { sniffMime } from "@/lib/attachments/resolve-mime-type";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteObject } from "@/lib/storage/delete-object";
import {
  lockAndCheckUserStorage,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { uploadObject } from "@/lib/storage/upload-object";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import { translateRequestSchema } from "@/schemas/workflows/workflows";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

export type TriggerTranslationError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.UNSUPPORTED_FILE_TYPE;
      readonly message: string;
    };

/**
 * Decodes a base64 data URL into a Buffer and MIME type for S3 storage.
 */
function decodeImageDataUrl(dataUrl: string): Buffer {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (match) {
    return Buffer.from(match[2], "base64");
  }
  return Buffer.from(dataUrl, "base64");
}

/**
 * Server action to initiate an asynchronous background translation via Inngest.
 * Persists the translation record to PostgreSQL, dispatches the Inngest workflow event,
 * and returns the unique translation ID for Realtime subscription.
 *
 * @param input - Translation request parameters matching translateRequestSchema.
 * @returns Result wrapping object with the initiated translationId.
 * @author Maruf Bepary
 */
export const triggerTranslation = defineAction(
  async (
    input: unknown,
  ): Promise<Result<{ translationId: string }, TriggerTranslationError>> => {
    const session = await requireSession();

    const { allowed, retryAfterSeconds } = checkRateLimit(
      `translation:${session.user.id}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message:
          "Rate limit exceeded. Please wait a moment before trying again.",
        retryAfterSeconds,
      });
    }

    const parsed = translateRequestSchema.safeParse(input);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => i.message);
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Invalid translation request: ${issues.join("; ")}`,
        issues,
      });
    }

    const {
      text: originalText,
      sourceLanguage,
      targetLanguage,
      modelId,
      reasoningEffort,
      attachment,
    } = parsed.data;

    const isImage = attachment?.type === "image";
    const sourceText =
      originalText?.trim() || attachment?.extractedText?.trim() || "";

    let decodedBuffer: Buffer | undefined;
    let attachmentMimeType: string | undefined;
    if (isImage && attachment?.dataUrl) {
      const buffer = decodeImageDataUrl(attachment.dataUrl);
      const sniffed = sniffMime(buffer);
      if (!sniffed || !ALLOWED_IMAGE_TYPES.has(sniffed)) {
        return fail({
          code: ERROR_CODE.UNSUPPORTED_FILE_TYPE,
          message:
            "Unsupported image file. Only PNG, JPEG, GIF, and WebP images are allowed.",
        });
      }
      decodedBuffer = buffer;
      attachmentMimeType = sniffed;
    }

    // ponytail: translation image S3 bytes are transient/uncounted in userUsedBytesSql;
    // the advisory lock closes the TOCTOU race against MAX_STORAGE_MB at admission time.
    const txResult = await db.transaction(async (tx) => {
      if (
        decodedBuffer &&
        !(await lockAndCheckUserStorage(
          tx,
          session.user.id,
          decodedBuffer.length,
        ))
      ) {
        return fail({
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
          message: STORAGE_LIMIT_MESSAGE,
        });
      }

      const [inserted] = await tx
        .insert(workflowTranslation)
        .values({
          userId: session.user.id,
          status: "pending",
          sourceLanguage,
          targetLanguage,
          sourceText,
          modelId: modelId || null,
        })
        .returning();

      return ok(inserted);
    });

    if (!txResult.ok) {
      return txResult;
    }
    const row = txResult.value;

    let attachmentS3Key: string | undefined;
    let uploadedToS3 = false;
    try {
      if (decodedBuffer) {
        attachmentS3Key = `translations/${row.id}/${sanitiseFilename(attachment!.name)}`;
        await uploadObject(attachmentS3Key, decodedBuffer, attachmentMimeType!);
        uploadedToS3 = true;
      }

      await inngest.send({
        name: "workflows/translate.execute",
        data: {
          translationId: row.id,
          userId: session.user.id,
          sourceLanguage,
          targetLanguage,
          sourceText,
          modelId: modelId || undefined,
          reasoningEffort,
          isImage,
          attachmentS3Key,
          attachmentMimeType,
        },
      });
    } catch (error) {
      if (uploadedToS3) {
        await deleteObject(attachmentS3Key!).catch(() => {});
      }
      await db
        .delete(workflowTranslation)
        .where(eq(workflowTranslation.id, row.id))
        .catch(() => {});
      throw error;
    }

    return ok({ translationId: row.id });
  },
);
