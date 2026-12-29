import type { StreamErrorEvent } from "@/types/error/stream-error-event";
/** Discriminated union of events emitted during workflow translation streaming. */
export type TranslationStreamEvent =
  | { type: "start"; translationId: string }
  | { type: "text-delta"; text: string }
  | { type: "finish"; translatedText: string }
  | StreamErrorEvent;
