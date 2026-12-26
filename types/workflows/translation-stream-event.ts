/** Discriminated union of events emitted during workflow translation streaming. */
export type TranslationStreamEvent =
  | { type: "start"; translationId: string }
  | { type: "text-delta"; text: string }
  | { type: "finish"; translatedText: string }
  | { type: "error"; message: string; code?: string };
