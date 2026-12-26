/** Callback that flushes pending edits from the markdown view and returns the latest content. */
export type MarkdownViewFlushFn = () => Promise<string | null> | null;
