"use server";

import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { ALLOWED_IMAGE_TYPES } from "@/config/attachments";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { workflowTranslation } from "@/drizzle/schemas/workflow-schema";
import { sniffMime } from "@/lib/attachments/resolve-mime-type";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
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
import type { TriggerTranslationError } from "@/types/actions/workflows/trigger-translation";
import type { Result } from "@/types/result";

const log = getLogger(["app", "workflows", "translation"]);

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

/** Maps a client submission to the same UUID only for the same actor and input. */
function translationRequestId(userId: string, input: object): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([userId, input]))
    .digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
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

    // Bind retries to the actor and validated payload, not a caller-supplied row ID.
    const id = parsed.data.requestId
      ? translationRequestId(session.user.id, parsed.data)
      : undefined;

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

      const insert = tx.insert(workflowTranslation).values({
        id,
        userId: session.user.id,
        status: "pending",
        sourceLanguage,
        targetLanguage,
        sourceText,
        modelId: modelId || null,
      });
      const [inserted] = await (id
        ? insert.onConflictDoNothing({ target: workflowTranslation.id })
        : insert
      ).returning();

      if (!inserted) {
        const [existing] = await tx
          .select()
          .from(workflowTranslation)
          .where(
            and(
              eq(workflowTranslation.id, id!),
              eq(workflowTranslation.userId, session.user.id),
            ),
          );
        if (!existing) {
          return fail(maskInternalError("recover translation request claim"));
        }
        return ok(existing);
      }

      if (decodedBuffer) {
        const key = `translations/${inserted.id}/${sanitiseFilename(attachment!.name)}`;
        try {
          await uploadObject(key, decodedBuffer, attachmentMimeType!);
        } catch (error) {
          await deleteObject(key).catch(() =>
            log.warn("Translation input cleanup failed"),
          );
          throw error;
        }
      }
      return ok(inserted);
    });

    if (!txResult.ok) return txResult;
    const row = txResult.value;
    if (row.status !== "pending") return ok({ translationId: row.id });

    const attachmentS3Key = decodedBuffer
      ? `translations/${row.id}/${sanitiseFilename(attachment!.name)}`
      : undefined;

    try {
      await inngest.send({
        id: `translation:${row.id}`,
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
    } catch {
      // Inngest may have accepted the event. Preserve the row and input for that worker.
      const failure = maskInternalError("confirm translation dispatch");
      return fail({
        ...failure,
        message: `Translation dispatch could not be confirmed. (Ref: ${failure.ref})`,
      });
    }

    return ok({ translationId: row.id });
  },
);
