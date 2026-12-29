import { streamText } from "ai";
import { and, eq, ne } from "drizzle-orm";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { PROMPTS } from "@/config/prompts";
import { db } from "@/drizzle/db";
import { workflowTranslation } from "@/drizzle/schemas/workflow-schema";
import { fetchProviderWithModel } from "@/lib/chat/fetch-provider-with-model";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { inngest } from "@/lib/inngest/client";
import { executionAbortRegistry } from "@/lib/inngest/execution-abort-registry";
import { translationChannel } from "@/lib/inngest/translation-channel";
import { getLogger } from "@/lib/logger";
import { deleteObject } from "@/lib/storage/delete-object";
import { downloadObject } from "@/lib/storage/download-object";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { TranslationStreamEvent } from "@/types/workflows/translation-stream-event";

const DELTA_COALESCE_INTERVAL_MS = 40;
const MAX_TRANSLATION_IMAGE_BYTES = 15 * 1024 * 1024;

const log = getLogger(["app", "inngest", "workflow", "translation"]);

/**
 * Represents translation workflow event data.
 *
 * @author Maruf Bepary
 */
interface TranslationWorkflowEventData {
  translationId: string;
  userId: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  modelId?: string;
  reasoningEffort?: ReasoningEffort;
  isImage?: boolean;
  attachmentS3Key?: string;
  attachmentMimeType?: string;
}

/**
 * Streams text delta chunks from an async iterable, coalescing flushes at set intervals.
 *
 * @param textStream - Text stream from AI SDK
 * @param emit - Stream emitter function
 * @returns Accumulated complete text
 * @author Maruf Bepary
 */
async function streamAndAccumulateText(
  stream: AsyncIterable<{ type: string; text?: string; error?: unknown }>,
  abortSignal: AbortSignal,
  emit: (event: TranslationStreamEvent) => Promise<void>,
): Promise<string> {
  let accumulated = "";
  let bufferedText = "";
  let lastFlushTime = 0;

  const flushTextDelta = async (): Promise<void> => {
    if (bufferedText.length === 0) return;
    const textToEmit = bufferedText;
    bufferedText = "";
    lastFlushTime = Date.now();
    await emit({
      type: "text-delta",
      text: textToEmit,
    });
  };

  for await (const part of stream) {
    if (part.type === "error") {
      throw part.error ?? new Error("Translation stream failed");
    }
    if (part.type === "text-delta" && typeof part.text === "string") {
      accumulated += part.text;
      bufferedText += part.text;
      if (Date.now() - lastFlushTime >= DELTA_COALESCE_INTERVAL_MS) {
        await flushTextDelta();
      }
    }
  }

  if (abortSignal.aborted) {
    throw new Error("Translation aborted");
  }

  await flushTextDelta();
  return accumulated;
}

/**
 * Inngest durable function executing AI document and text translation workflows.
 * Runs in the background, streams tokens in real-time over Inngest Realtime,
 * survives page reloads/navigating away, and persists results to PostgreSQL.
 *
 * @author Maruf Bepary
 */
export const executeTranslationWorkflow = inngest.createFunction(
  {
    id: "execute-translation-workflow",
    retries: 0,
    concurrency: { limit: 1, key: "event.data.translationId" },
    cancelOn: [
      { event: "workflows/translate.cancel", match: "data.translationId" },
    ],
    triggers: [{ event: "workflows/translate.execute" }],
    onFailure: async ({ event, error }) => {
      const data = event.data.event.data as TranslationWorkflowEventData;
      const appErr = toAppError(error);
      await db
        .update(workflowTranslation)
        .set({
          status: "failed",
          errorMessage: appErr.message,
        })
        .where(
          and(
            eq(workflowTranslation.id, data.translationId),
            ne(workflowTranslation.status, "completed"),
            ne(workflowTranslation.status, "failed"),
          ),
        );
      if (data.attachmentS3Key) {
        await deleteObject(data.attachmentS3Key).catch(() => undefined);
      }
    },
  },
  async ({ event }) => {
    const {
      translationId,
      userId,
      sourceLanguage,
      targetLanguage,
      sourceText,
      modelId,
      reasoningEffort,
      isImage,
      attachmentS3Key,
      attachmentMimeType,
    } = event.data as TranslationWorkflowEventData;

    const ch = translationChannel({ translationId });

    const emit = async (data: TranslationStreamEvent) => {
      try {
        await inngest.realtime.publish(ch.stream, data);
      } catch (err) {
        log.warn(
          "Failed to publish translation stream event to Inngest Realtime",
          {
            error: err instanceof Error ? err.message : String(err),
            type: data.type,
            translationId,
          },
        );
      }
    };

    // A failed claim is a job failure, not a cancellation. onFailure owns cleanup.
    const startedRows = await db
      .update(workflowTranslation)
      .set({ status: "translating" })
      .where(
        and(
          eq(workflowTranslation.id, translationId),
          eq(workflowTranslation.status, "pending"),
        ),
      )
      .returning({ id: workflowTranslation.id });

    if (startedRows.length === 0) {
      return { success: false, cancelled: true, translationId };
    }

    const abortHandle = executionAbortRegistry.register(
      `translation:${translationId}`,
      userId,
    );

    try {
      await emit({
        type: "start",
        translationId,
      });

      const resolved = modelId
        ? await fetchProviderWithModel(userId, { modelId })
        : await resolveDefaultChatProvider(userId);

      if (isImage && !resolved.modelRow?.capVision) {
        throw new AppException({
          code: ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED,
          message:
            "Selected model does not support vision for image translation.",
        });
      }

      const imagePayload: Buffer | undefined =
        isImage && attachmentS3Key
          ? await downloadObject(attachmentS3Key, {
              maxBytes: MAX_TRANSLATION_IMAGE_BYTES,
            })
          : undefined;

      const sourceDesc =
        sourceLanguage === "auto" ||
        sourceLanguage === "Detect Language" ||
        sourceLanguage === "Auto Detect"
          ? "automatically detected language"
          : sourceLanguage;

      const prompt = PROMPTS.WORKFLOWS.TRANSLATE(
        sourceDesc,
        targetLanguage,
        sourceText,
        isImage,
      );

      const result = streamText({
        model: resolved.sdkProvider.chat(resolved.modelId),
        abortSignal: abortHandle.controller.signal,
        timeout: EXECUTION_TIMEOUTS.LLM_STREAM,
        headers: reasoningEffort
          ? { "x-ai-client-reasoning-effort": reasoningEffort }
          : undefined,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              ...(isImage && imagePayload
                ? [
                    {
                      type: "file" as const,
                      data: imagePayload,
                      mediaType: attachmentMimeType || "image/png",
                    },
                  ]
                : []),
            ],
          },
        ],
      });

      const accumulated = await streamAndAccumulateText(
        result.stream,
        abortHandle.controller.signal,
        emit,
      );

      const finalTranslated = accumulated.trim();

      const completedRows = await db
        .update(workflowTranslation)
        .set({
          status: "completed",
          translatedText: finalTranslated,
        })
        .where(
          and(
            eq(workflowTranslation.id, translationId),
            eq(workflowTranslation.status, "translating"),
          ),
        )
        .returning({ id: workflowTranslation.id });

      if (completedRows.length === 0) {
        return { success: false, cancelled: true, translationId };
      }
      await emit({
        type: "finish",
        translatedText: finalTranslated,
      });
      return { success: true, translationId, translatedText: finalTranslated };
    } catch (error) {
      const appErr = toAppError(error);
      const errorMessage = appErr.message;

      log.error(
        "Translation workflow failed (translationId: {translationId}): {error}",
        {
          translationId,
          error: error instanceof Error ? error.message : errorMessage,
          code: appErr.code,
        },
      );

      const failedRows = await db
        .update(workflowTranslation)
        .set({
          status: "failed",
          errorMessage,
        })
        .where(
          and(
            eq(workflowTranslation.id, translationId),
            eq(workflowTranslation.status, "translating"),
          ),
        )
        .returning({ id: workflowTranslation.id });

      if (failedRows.length > 0) {
        await emit({
          type: "error",
          ...appErr,
        });
        throw error;
      }

      return { success: false, cancelled: true, translationId };
    } finally {
      abortHandle.release();
      if (attachmentS3Key) {
        await deleteObject(attachmentS3Key).catch((err) => {
          log.warn("Failed to delete temporary translation S3 image", {
            attachmentS3Key,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }
  },
);
