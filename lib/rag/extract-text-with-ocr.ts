import { APICallError } from "ai";
import { z } from "zod";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";
import { generateStructuredObject } from "@/lib/chat/generate-structured-object";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { getLogger } from "@/lib/logger";
import { MAX_DOCUMENT_CHARS_LIMIT } from "@/lib/rag/extract-text-server";
import { resolveOcrModelProvider } from "@/lib/rag/resolve-ocr-model-provider";
import { splitPdfIntoBatches } from "@/lib/rag/split-pdf-batches";

const log = getLogger(["app", "rag", "ocr"]);

const ocrBatchOutputSchema = z.object({
  markdown: z.string(),
  hasText: z.boolean(),
});

const OCR_SYSTEM_PROMPT =
  "You are a precise OCR transcription engine. Extract all visible text, headings, tables, and lists from the attached PDF pages into clean GitHub-Flavored Markdown. Preserve reading order and original wording. Do not summarize, comment, or refuse. If the pages contain no legible text, set hasText to false and markdown to an empty string.";

/**
 * Parameters for extracting text from a scanned/image-only PDF via an LLM OCR model.
 *
 * @author Maruf Bepary
 */
export interface ExtractTextWithOcrParams {
  buffer: Buffer;
  documentName: string;
  userId: string;
  abortSignal?: AbortSignal;
}

/**
 * Reads an HTTP status code from AI SDK or generic error objects when present.
 */
function getHttpStatusCode(error: unknown): number | undefined {
  if (APICallError.isInstance(error)) return error.statusCode;
  const candidate = error as { statusCode?: number; status?: number } | null;
  return candidate?.statusCode ?? candidate?.status;
}

/**
 * Classifies OCR batch failures so transient provider errors retry via Inngest
 * while unsupported-media / unreadable-PDF errors surface as `RagExtractionEmptyError`.
 */
function classifyOcrError(error: unknown, documentName: string): Error {
  if (isRateLimitError(error)) {
    return error instanceof RateLimitError
      ? error
      : new RateLimitError(
          error instanceof Error ? error.message : "OCR rate limit exceeded",
        );
  }

  const statusCode = getHttpStatusCode(error);
  if (statusCode === 400 || statusCode === 415 || statusCode === 422) {
    const detail = error instanceof Error ? error.message : String(error);
    return new RagExtractionEmptyError(
      `OCR model could not process PDF "${documentName}": ${detail}`,
    );
  }

  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Extracts Markdown text from a scanned/image-only PDF by splitting it into page batches
 * and running structured OCR against the user's explicitly configured Default OCR Model.
 *
 * @param params - Raw PDF buffer, display name, owner user ID, and optional abort signal
 * @returns Combined Markdown text clamped to `MAX_DOCUMENT_CHARS_LIMIT`
 * @throws {RagExtractionEmptyError} When OCR model is missing, PDF is unreadable/unsupported, or no text is found
 * @throws {RateLimitError} When the OCR provider returns HTTP 429
 * @author Maruf Bepary
 */
export async function extractTextWithOcr({
  buffer,
  documentName,
  userId,
  abortSignal,
}: ExtractTextWithOcrParams): Promise<string> {
  const resolved = await resolveOcrModelProvider(userId);

  let batches: Awaited<ReturnType<typeof splitPdfIntoBatches>>;
  try {
    batches = await splitPdfIntoBatches(buffer, env.KB_OCR_PAGES_PER_BATCH);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new RagExtractionEmptyError(
      `Failed to prepare PDF "${documentName}" for OCR: ${detail}`,
    );
  }

  const sections: string[] = [];
  let totalChars = 0;

  for (const batch of batches) {
    if (totalChars >= MAX_DOCUMENT_CHARS_LIMIT) {
      log.info(
        "Stopping OCR early after reaching MAX_DOCUMENT_CHARS_LIMIT (doc: {name})",
        { name: documentName },
      );
      break;
    }

    try {
      const output = await generateStructuredObject({
        model: resolved.sdkProvider.chat(resolved.modelId),
        schema: ocrBatchOutputSchema,
        schemaName: "OcrBatchResult",
        schemaDescription: "Extracted Markdown text from PDF pages",
        system: OCR_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Extract all text from pages ${batch.startPage}-${batch.endPage} of "${documentName}" as Markdown.`,
              },
              {
                type: "file",
                data: batch.buffer,
                mediaType: "application/pdf",
              },
            ],
          },
        ],
        temperature: 0,
        timeout: RAG_CONFIG.LLM_TIMEOUT,
        abortSignal,
      });

      const trimmed = output.markdown.trim();
      if (output.hasText && trimmed.length > 0) {
        sections.push(trimmed);
        totalChars += trimmed.length + (sections.length > 1 ? 2 : 0);
      }
    } catch (err) {
      throw classifyOcrError(err, documentName);
    }
  }

  const combined = sections.join("\n\n").slice(0, MAX_DOCUMENT_CHARS_LIMIT);
  if (!combined.trim()) {
    throw new RagExtractionEmptyError(
      `OCR extracted no readable text from "${documentName}".`,
    );
  }

  return combined;
}
