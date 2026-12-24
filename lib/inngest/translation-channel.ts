import { channel, staticSchema } from "inngest/realtime";
import type { TranslationStreamEvent } from "@/types/workflows/translation-stream-event";

/**
 * Realtime channel for streaming workflow translation tokens and completion status.
 * Parametrised by translationId to scope events per translation execution.
 */
export const translationChannel = channel({
  name: ({ translationId }: { translationId: string }) =>
    `translation:${translationId}`,
  topics: {
    stream: { schema: staticSchema<TranslationStreamEvent>() },
  },
});
