import type { LanguageModel, ModelMessage } from "ai";
import type { z } from "zod";

/**
 * Parameters for structured object generation with AI SDK `Output.object`.
 *
 * @author Maruf Bepary
 */
export type GenerateStructuredObjectParams<T extends z.ZodTypeAny> = {
  model: LanguageModel;
  schema: T;
  schemaName?: string;
  schemaDescription?: string;
  system: string;
  temperature?: number;
  /** Optional timeout configuration passed to `generateText`. */
  timeout?: { firstChunkMs?: number; stepMs?: number } | number;
  /** Optional abort signal passed to `generateText`. */
  abortSignal?: AbortSignal;
  /** Optional fallback transformer when JSON parses cleanly but misses strict schema constraints. */
  salvage?: (parsed: unknown) => z.infer<T> | null;
} & StructuredObjectInput;

export type StructuredObjectInput =
  | { prompt: string; messages?: never }
  | { messages: ModelMessage[]; prompt?: never };
