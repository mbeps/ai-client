/**
 * Parsed stream part emitted by the inline reasoning parser.
 */
export type StreamContentPart = {
  type: "text" | "reasoning";
  text: string;
};
