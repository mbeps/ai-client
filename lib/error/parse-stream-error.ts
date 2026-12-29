import { z } from "zod";
import { ERROR_CODE } from "@/lib/error/error-code";
import type { StreamErrorEvent } from "@/types/error/stream-error-event";

const streamErrorSchema = z.object({
  type: z.literal("error"),
  message: z.string().min(1),
  code: z.enum(ERROR_CODE).optional(),
  ref: z
    .string()
    .regex(/^[a-f0-9]{8}$/)
    .optional(),
  retryAfterSeconds: z.number().nonnegative().optional(),
  invalidCount: z.number().int().nonnegative().optional(),
});

/** Validates realtime error payloads independently from producer types. */
export function parseStreamError(
  event: unknown,
  fallback: string,
): StreamErrorEvent {
  try {
    return streamErrorSchema.parse(event);
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    return { type: "error", message: fallback };
  }
}
