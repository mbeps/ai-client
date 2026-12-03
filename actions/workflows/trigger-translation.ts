"use server";

import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { workflowTranslation } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteObject } from "@/lib/storage/delete-object";
import { uploadObject } from "@/lib/storage/upload-object";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import { translateRequestSchema } from "@/schemas/workflows/workflows";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Decodes a base64 data URL into a Buffer and MIME type for S3 storage.
 */
function decodeImageDataUrl(
  dataUrl: string,
  fallbackMimeType: string,
): { buffer: Buffer; mimeType: string } {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (match) {
    return {
      mimeType: match[1] || fallbackMimeType,
      buffer: Buffer.from(match[2], "base64"),
    };
  }
  return {
    mimeType: fallbackMimeType,
    buffer: Buffer.from(dataUrl, "base64"),
  };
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
  ): Promise<Result<{ translationId: string }, CommonError>> => {
    const session = await requireSession();

    const { allowed } = checkRateLimit(
      `translation:${session.user.id}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message:
          "Rate limit exceeded. Please wait a moment before trying again.",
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

    const [row] = await db
      .insert(workflowTranslation)
      .values({
        userId: session.user.id,
        status: "pending",
        sourceLanguage,
        targetLanguage,
        sourceText,
        modelId: modelId || null,
        attachmentName: attachment?.name || null,
        attachmentType: attachment?.type || null,
      })
      .returning();

    let attachmentS3Key: string | undefined;
    let attachmentMimeType: string | undefined;
    if (isImage && attachment?.dataUrl) {
      const decoded = decodeImageDataUrl(
        attachment.dataUrl,
        attachment.mimeType || "image/png",
      );
      attachmentMimeType = decoded.mimeType;
      attachmentS3Key = `translations/${row.id}/${sanitiseFilename(attachment.name)}`;
      await uploadObject(attachmentS3Key, decoded.buffer, decoded.mimeType);
    }

    try {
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
      if (attachmentS3Key) {
        await deleteObject(attachmentS3Key).catch(() => {});
      }
      throw error;
    }

    return ok({ translationId: row.id });
  },
);
