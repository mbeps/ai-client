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
const REASONING_EFFORT_FORMATS = [
  "none",
  "openai",
  "openrouter",
  "anthropic",
] as const;

/**
 * Type representing supported reasoning effort formats.
 *
 * @author Maruf Bepary
 */
export type ReasoningEffortFormat = (typeof REASONING_EFFORT_FORMATS)[number];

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
 * Type representing reasoning effort levels.
 *
 * @author Maruf Bepary
 */
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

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
const registryProviderSchema = z.object({
  name: z.string().min(1).max(100),
  baseUrl: providerBaseUrlSchema,
  requiresKey: z.boolean(),
  apiKey: z.string().max(4096).nullable().optional(),
  headers: providerHeadersSchema.optional(),
  isEnabled: z.boolean().optional(),
  models: z.array(registryModelSchema).max(1000),
});

/**
 * Validates the complete provider registry export format.
 * Includes version for future compatibility and export timestamp.
 * Providers array capped at 100 for practical limits and total models at 5,000.
 * Use for exporting and importing the entire provider and model registry.
 *
 * @author Maruf Bepary
 */
export const registryExportSchema = z
  .object({
    version: z.literal("1"),
    exportedAt: z.iso.datetime(),
    providers: z.array(registryProviderSchema).max(100),
  })
  .superRefine((data, ctx) => {
    const seenNames = new Set<string>();
    let totalModels = 0;

    data.providers.forEach((provider, index) => {
      if (seenNames.has(provider.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["providers", index, "name"],
          message: `Duplicate provider name "${provider.name}" in import payload`,
        });
      }
      seenNames.add(provider.name);
      totalModels += provider.models.length;
    });

    if (totalModels > 5000) {
      ctx.addIssue({
        code: "custom",
        path: ["providers"],
        message: "Total imported models must not exceed 5,000",
      });
    }
  });

/**
 * Validates input parameters for exporting provider registries.
 * Optionally limits export to a subset of provider IDs.
 *
 * @author Maruf Bepary
 */
export const exportProviderRegistryInputSchema = z.object({
  providerIds: z.array(idField).max(100).optional(),
});

/**
 * Validates input payload for importing full provider registries.
 * Alias for the versioned registry export schema.
 *
 * @author Maruf Bepary
 */
export const importProviderRegistryInputSchema = registryExportSchema;

/**
 * Union type representing the supported capabilities of a provider model: chat, embedding, or both.
 *
 * @author Maruf Bepary
 */
export type ProviderModelType = z.infer<typeof providerModelTypeSchema>;

/**
 * Validates input for importing a provider registry.
 * Must conform to the registryExportSchema format.
 * Allows bulk import of providers and models.
 *
 * @author Maruf Bepary
 */
export type CreateProviderInput = z.infer<typeof createProviderSchema>;

/**
 * TypeScript type for update provider input.
 *
 * @author Maruf Bepary
 */
export type UpdateProviderInput = z.infer<typeof updateProviderSchema>;

/**
 * TypeScript type for create model input.
 *
 * @author Maruf Bepary
 */
export type CreateModelInput = z.infer<typeof createModelSchema>;

/**
 * TypeScript type for update model input.
 *
 * @author Maruf Bepary
 */
export type UpdateModelInput = z.infer<typeof updateModelSchema>;

/**
 * TypeScript type for complete registry export.
 *
 * @author Maruf Bepary
 */
export type RegistryExport = z.infer<typeof registryExportSchema>;

/**
 * TypeScript type for export provider registry input.
 *
 * @author Maruf Bepary
 */
export type ExportProviderRegistryInput = z.infer<
  typeof exportProviderRegistryInputSchema
>;

/**
 * TypeScript type for import provider registry input.
 *
 * @author Maruf Bepary
 */
export type ImportProviderRegistryInput = z.infer<
  typeof importProviderRegistryInputSchema
>;
