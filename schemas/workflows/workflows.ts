import { z } from "zod";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";
import { modelIdField } from "@/schemas/shared-fields";

/**
 * Validates a translation request.
 * Ensures all required fields are present and within reasonable limits.
 *
 */
export const translateRequestSchema = z
  .object({
    requestId: z.uuid().optional(),
    text: z.string().max(5000).optional(),
    sourceLanguage: z.string().min(1).max(50),
    targetLanguage: z.string().min(1).max(50),
    modelId: modelIdField.optional(),
    reasoningEffort: reasoningEffortSchema.optional(),
    attachment: z
      .object({
        name: z.string().min(1).max(255),
        type: z.enum(["image", "document"]),
        mimeType: z.string().min(1).max(128),
        dataUrl: z.string().max(15_000_000).optional(),
        extractedText: z.string().max(50_000).optional(),
      })
      .optional(),
  })
  .refine(
    (data) => {
      if (data.attachment?.type === "image") {
        return Boolean(data.attachment.dataUrl?.trim());
      }
      if (data.text?.trim()) return true;
      if (
        data.attachment?.type === "document" &&
        data.attachment.extractedText?.trim()
      ) {
        return true;
      }
      return false;
    },
    {
      message:
        "Either text, a non-empty image, or a document with content must be provided",
    },
  );
