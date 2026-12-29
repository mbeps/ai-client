import { z } from "zod";
import { idField, nameField } from "@/schemas/shared-fields";

/**
 * Enumeration of AI model types available from providers.
 * - "chat": Large Language Models (LLMs) for conversational AI
 * - "embedding": Embedding models for semantic search and RAG
 * - "both": Models supporting both chat and embedding capabilities
 *
 * @author Maruf Bepary
 */
export const providerModelTypeSchema = z.enum(["chat", "embedding", "both"]);

/**
 * Supported reasoning effort payload formats for OpenAI-compatible proxies.
 * - "none": No request parameter sent; reasoning is model-default or automatic
 * - "openai": Standard `reasoning_effort: "low" | "medium" | "high"`
 * - "openrouter": OpenRouter format `reasoning: { effort: "low" | "medium" | "high" }`
 * - "anthropic": Anthropic / LiteLLM format `thinking: { type: "enabled", budget_tokens: number }`
 *
 * @author Maruf Bepary
 */
export const REASONING_EFFORT_FORMATS = [
  "none",
  "openai",
  "openrouter",
  "anthropic",
] as const;

/**
 * Validates reasoning effort formatting options for provider models.
 *
 * @author Maruf Bepary
 */
export const reasoningEffortFormatSchema = z.enum(REASONING_EFFORT_FORMATS);

/**
 * Supported reasoning effort intensity levels.
 *
 * @author Maruf Bepary
 */
export const REASONING_EFFORTS = ["off", "low", "medium", "high"] as const;

/**
 * Validates reasoning effort level selection.
 *
 * @author Maruf Bepary
 */
export const reasoningEffortSchema = z.enum(REASONING_EFFORTS);

/**
 * Validates arbitrary model-level JSON options passed through to completion requests.
 *
 * @author Maruf Bepary
 */
export const modelOptionsSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (val) => JSON.stringify(val).length <= 16_384,
    "Model options payload must not exceed 16,384 characters",
  );

const providerBaseUrlSchema = z
  .url("Invalid provider URL")
  .max(1024)
  .refine((val) => {
    try {
      const u = new URL(val);
      return (
        (u.protocol === "http:" || u.protocol === "https:") &&
        !u.username &&
        !u.password
      );
    } catch {
      return false;
    }
  }, "Provider URL must use http(s) without credentials");

/**
 * Returns true if the string contains any ASCII control character (`<= 0x1F` or `0x7F`).
 */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates custom HTTP headers as key-value pairs for provider endpoints.
 * Rejects control characters (and `:` in header names) to prevent header injection.
 *
 * @author Maruf Bepary
 */
const providerHeadersSchema = z
  .record(
    z
      .string()
      .min(1)
      .max(256)
      .refine(
        (k) => !hasControlChar(k) && !k.includes(":"),
        "Invalid header name",
      ),
    z
      .string()
      .max(4096)
      .refine(
        (v) => !hasControlChar(v),
        "Header value must not contain control characters",
      ),
  )
  .refine(
    (headers) => Object.keys(headers).length <= 50,
    "Provider headers must not exceed 50 entries",
  );

/**
 * Validates creation of a new OpenAI-compatible AI provider.
 * Name required; baseUrl must be valid URL (e.g., https://api.openai.com).
 * apiKey optional (some providers allow key-free usage); headers for custom authentication.
 * isEnabled controls visibility and availability for model selection.
 * requiresKey flag indicates whether this provider mandates API key configuration.
 *
 * @author Maruf Bepary
 */
export const createProviderSchema = z.object({
  name: nameField,
  baseUrl: providerBaseUrlSchema,
  apiKey: z.string().max(4096).optional().nullable(),
  headers: providerHeadersSchema.optional(),
  isEnabled: z.boolean().optional(),
  requiresKey: z.boolean().optional(),
});

/**
 * Validates updates to an existing provider configuration.
 * All fields optional to enable selective updates of name, URL, API key, or headers.
 * At least one field must be provided to prevent no-op updates.
 *
 * @author Maruf Bepary
 */
export const updateProviderSchema = createProviderSchema
  .partial()
  .extend({
    clearHeaders: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * Validates registration of a single AI model from a provider.
 * providerId links model to the provider account.
 * modelId is the provider's internal model identifier (e.g., "gpt-4", "claude-opus").
 * Label is the user-facing display name.
 * modelType specifies whether model is for chat, embedding, or both.
 * contextWindow specifies token limit (e.g., 4096, 128000).
 * embeddingDimensions applies only to embedding models (e.g., 1536 for OpenAI).
 * Capability flags (tools, vision, reasoning, structuredOutput) indicate advanced features.
 * isEnabled controls availability for use in chats.
 *
 * @author Maruf Bepary
 */
export const createModelSchema = z.object({
  providerId: idField,
  modelId: z.string().min(1).max(255),
  label: z.string().min(1).max(255),
  modelType: providerModelTypeSchema,
  contextWindow: z.number().int().positive().max(10_000_000).default(128000),
  embeddingDimensions: z
    .number()
    .int()
    .positive()
    .max(100_000)
    .nullable()
    .optional(),
  capTools: z.boolean().optional(),
  capVision: z.boolean().optional(),
  capReasoning: z.boolean().optional(),
  capStructuredOutput: z.boolean().optional(),
  reasoningEffortFormat: reasoningEffortFormatSchema.optional(),
  modelOptions: modelOptionsSchema.nullable().optional(),
  isEnabled: z.boolean().optional(),
});

/**
 * Validates updates to an existing model configuration.
 * All fields optional to enable selective updates.
 * At least one field must be provided to prevent no-op updates.
 *
 * @author Maruf Bepary
 */
export const updateModelSchema = createModelSchema
  .omit({ providerId: true, modelId: true, contextWindow: true })
  .partial()
  .extend({
    contextWindow: z.number().int().positive().max(10_000_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * Capability metadata for a registered model.
 * Boolean flags indicate supported features (tools, vision, reasoning, structured output).
 *
 * @author Maruf Bepary
 */
const registryCapabilitiesSchema = z.object({
  tools: z.boolean(),
  vision: z.boolean(),
  reasoning: z.boolean(),
  structuredOutput: z.boolean(),
});

/**
 * Represents a model in the provider registry export/import format.
 * Includes full model metadata for serialization and transport.
 * isManuallyAdded flag indicates whether model was auto-discovered or manually added.
 *
 * @author Maruf Bepary
 */
const registryModelSchema = z.object({
  modelId: z.string().min(1).max(255),
  label: z.string().min(1).max(255),
  modelType: providerModelTypeSchema,
  contextWindow: z.number().int().positive().max(10_000_000),
  embeddingDimensions: z.number().int().positive().max(100_000).nullable(),
  capabilities: registryCapabilitiesSchema,
  reasoningEffortFormat: reasoningEffortFormatSchema.optional(),
  modelOptions: modelOptionsSchema.nullable().optional(),
  isManuallyAdded: z.boolean(),
  isEnabled: z.boolean().optional(),
});

/**
 * Represents a provider in the registry export/import format.
 * Includes all provider metadata and associated models for serialization.
 * Models array capped at 500 per provider for practical limits.
 *
 * @author Maruf Bepary
 */
export const registryProviderSchema = z.object({
  name: z.string().min(1).max(100),
  baseUrl: providerBaseUrlSchema,
  requiresKey: z.boolean(),
  apiKey: z.string().max(4096).nullable().optional(),
  headers: providerHeadersSchema.optional(),
  isEnabled: z.boolean().optional(),
  models: z.array(registryModelSchema).max(1000),
});

export const listModelsFilterSchema = z
  .object({
    providerId: idField.optional(),
    type: providerModelTypeSchema.optional(),
    isEnabled: z.boolean().optional(),
  })
  .optional();

/** Model registry HTTP representation, with JSON timestamps revived at the cache boundary. */
export const modelListResponseSchema = z.array(
  z.object({
    id: z.string(),
    providerId: z.string(),
    userId: z.string(),
    modelId: z.string(),
    label: z.string(),
    modelType: providerModelTypeSchema,
    contextWindow: z.number(),
    embeddingDimensions: z.number().nullable(),
    capTools: z.boolean(),
    capVision: z.boolean(),
    capReasoning: z.boolean(),
    capStructuredOutput: z.boolean(),
    reasoningEffortFormat: reasoningEffortFormatSchema,
    modelOptions: z.string().nullable(),
    isManuallyAdded: z.boolean(),
    isEnabled: z.boolean(),
    providerName: z.string(),
    providerIsEnabled: z.boolean(),
    createdAt: z.iso.datetime().transform((value) => new Date(value)),
    updatedAt: z.iso.datetime().transform((value) => new Date(value)),
  }),
);
