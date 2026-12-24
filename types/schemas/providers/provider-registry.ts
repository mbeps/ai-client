import type { z } from "zod";
import type {
  createModelSchema,
  createProviderSchema,
  providerModelTypeSchema,
  REASONING_EFFORT_FORMATS,
  REASONING_EFFORTS,
  updateModelSchema,
  updateProviderSchema,
} from "@/schemas/providers/provider-registry";

/**
 * Type representing supported reasoning effort formats.
 *
 * @author Maruf Bepary
 */
export type ReasoningEffortFormat = (typeof REASONING_EFFORT_FORMATS)[number];

/**
 * Type representing reasoning effort levels.
 *
 * @author Maruf Bepary
 */
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/**
 * Union type representing the supported capabilities of a provider model: chat, embedding, or both.
 *
 * @author Maruf Bepary
 */
export type ProviderModelType = z.infer<typeof providerModelTypeSchema>;

/**
 * TypeScript type for create provider input.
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
