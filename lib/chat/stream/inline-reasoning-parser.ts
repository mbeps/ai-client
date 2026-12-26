import type { LanguageModelMiddleware } from "ai";
import type { StreamContentPart } from "@/types/lib/chat/stream/inline-reasoning-parser";

export const INTERNAL_THINK_OPEN = "\uE000think\uE001";
export const INTERNAL_THINK_CLOSE = "\uE000/think\uE001";

const REASONING_DELIMITER_PAIRS = [
  { open: INTERNAL_THINK_OPEN, close: INTERNAL_THINK_CLOSE },
  { open: "<think>", close: "</think>" },
  { open: "<thinking>", close: "</thinking>" },
  { open: "<thought>", close: "</thought>" },
  { open: "<reasoning>", close: "</reasoning>" },
  { open: "[THINK]", close: "[/THINK]" },
  { open: "◁think▷", close: "◁/think▷" },
] as const;

const CODE_FENCE = "```";

/** Function type for the language model middleware `wrapStream` hook. */
type WrapStreamFn = NonNullable<LanguageModelMiddleware["wrapStream"]>;
/** Individual chunk emitted by the underlying v4 language model stream. */
type V4StreamPart =
  Awaited<
    ReturnType<Parameters<WrapStreamFn>[0]["doStream"]>
  >["stream"] extends ReadableStream<infer C>
    ? C
    : never;

/**
 * Finds the start index of a trailing substring that is a partial prefix of any tag.
 *
 * @param text - Buffered text to inspect
 * @param tags - Candidate delimiter tags
 * @returns Start index of the potential prefix, or `null` if none matches
 */
function findPotentialTagPrefix(
  text: string,
  tags: readonly string[],
): number | null {
  const maxPrefixLen = Math.max(...tags.map((t) => t.length)) - 1;
  const start = Math.max(0, text.length - maxPrefixLen);

  for (let i = start; i < text.length; i++) {
    const suffix = text.slice(i);
    if (tags.some((t) => t.startsWith(suffix) && t !== suffix)) {
      return i;
    }
  }
  return null;
}

/**
 * Locates the earliest opening reasoning delimiter in the given buffer.
 *
 * @param buffer - Text buffer to scan
 * @returns Index of the earliest opening tag and its delimiter pair, or `-1`/`null`
 */
function findEarliestOpenTag(buffer: string): {
  index: number;
  pair: (typeof REASONING_DELIMITER_PAIRS)[number] | null;
} {
  let index = -1;
  let pair: (typeof REASONING_DELIMITER_PAIRS)[number] | null = null;
  for (const candidate of REASONING_DELIMITER_PAIRS) {
    const idx = buffer.indexOf(candidate.open);
    if (idx !== -1 && (index === -1 || idx < index)) {
      index = idx;
      pair = candidate;
    }
  }
  return { index, pair };
}

/**
 * Creates a stateful streaming parser that strips inline reasoning tags and emits typed chunks.
 * Handles split tag boundaries across chunks, unclosed tags on abort, and markdown code fences.
 *
 * @returns Parser instance with `push` and `flush` methods
 */
export function createInlineReasoningParser() {
  let activeCloseTag: string | null = null;
  let buffer = "";
  let inCodeFence = false;

  const openTags = REASONING_DELIMITER_PAIRS.map((p) => p.open);

  function consumeReasoningBuffer(parts: StreamContentPart[]): boolean {
    const closeTag = activeCloseTag as string;
    const closeIdx = buffer.indexOf(closeTag);
    if (closeIdx !== -1) {
      const reasoningText = buffer.slice(0, closeIdx);
      if (reasoningText.length > 0) {
        parts.push({ type: "reasoning", text: reasoningText });
      }
      buffer = buffer.slice(closeIdx + closeTag.length);
      if (buffer.startsWith("\n")) {
        buffer = buffer.slice(1);
      }
      activeCloseTag = null;
      return true;
    }

    const prefixIdx = findPotentialTagPrefix(buffer, [closeTag]);
    if (prefixIdx !== null) {
      const toEmit = buffer.slice(0, prefixIdx);
      buffer = buffer.slice(prefixIdx);
      if (toEmit.length > 0) {
        parts.push({ type: "reasoning", text: toEmit });
      }
      return false;
    }

    parts.push({ type: "reasoning", text: buffer });
    buffer = "";
    return false;
  }

  function consumeTextBuffer(parts: StreamContentPart[]): boolean {
    const fenceIdx = buffer.indexOf(CODE_FENCE);
    const earliest = inCodeFence
      ? { index: -1, pair: null }
      : findEarliestOpenTag(buffer);

    if (
      fenceIdx !== -1 &&
      (earliest.index === -1 || fenceIdx < earliest.index)
    ) {
      parts.push({ type: "text", text: buffer.slice(0, fenceIdx + 3) });
      buffer = buffer.slice(fenceIdx + 3);
      inCodeFence = !inCodeFence;
      return true;
    }

    if (earliest.index !== -1 && earliest.pair !== null) {
      const textBefore = buffer.slice(0, earliest.index);
      if (textBefore.length > 0) {
        parts.push({ type: "text", text: textBefore });
      }
      buffer = buffer.slice(earliest.index + earliest.pair.open.length);
      if (buffer.startsWith("\n")) {
        buffer = buffer.slice(1);
      }
      activeCloseTag = earliest.pair.close;
      return true;
    }

    const candidateTags = inCodeFence
      ? [CODE_FENCE]
      : [...openTags, CODE_FENCE];
    const prefixIdx = findPotentialTagPrefix(buffer, candidateTags);
    if (prefixIdx !== null) {
      const toEmit = buffer.slice(0, prefixIdx);
      buffer = buffer.slice(prefixIdx);
      if (toEmit.length > 0) {
        parts.push({ type: "text", text: toEmit });
      }
      return false;
    }

    parts.push({ type: "text", text: buffer });
    buffer = "";
    return false;
  }

  function push(chunk: string): StreamContentPart[] {
    buffer += chunk;
    const parts: StreamContentPart[] = [];

    while (buffer.length > 0) {
      const shouldContinue =
        activeCloseTag !== null
          ? consumeReasoningBuffer(parts)
          : consumeTextBuffer(parts);
      if (!shouldContinue) break;
    }

    return parts;
  }

  function flush(): StreamContentPart[] {
    const parts: StreamContentPart[] = [];
    if (buffer.length > 0) {
      parts.push({
        type: activeCloseTag !== null ? "reasoning" : "text",
        text: buffer,
      });
      buffer = "";
    }
    return parts;
  }

  return { push, flush };
}

/**
 * Splits a complete string into concatenated reasoning and visible text segments.
 *
 * @param raw - Raw model output string
 * @returns Extracted reasoning and text content
 */
function stripInlineReasoning(raw: string): {
  reasoning: string;
  text: string;
} {
  const parser = createInlineReasoningParser();
  const parts = [...parser.push(raw), ...parser.flush()];
  const reasoning = parts
    .filter((p) => p.type === "reasoning")
    .map((p) => p.text)
    .join("");
  const text = parts
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("");
  return { reasoning, text };
}

/**
 * Creates an AI SDK 7 `LanguageModelMiddleware` (`v4`) that extracts inline
 * reasoning tags (`<think>`, `<thinking>`, `<thought>`, `<reasoning>`, `[THINK]`,
 * `◁think▷`) from both `wrapGenerate` and `wrapStream` outputs across all consumers.
 */
export function createInlineReasoningMiddleware(): LanguageModelMiddleware {
  return {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate();
      const transformedContent: typeof result.content = [];

      for (const part of result.content) {
        if (part.type !== "text") {
          transformedContent.push(part);
          continue;
        }
        const { reasoning, text } = stripInlineReasoning(part.text);
        if (!reasoning) {
          transformedContent.push(part);
          continue;
        }
        transformedContent.push({ type: "reasoning", text: reasoning });
        if (text.length > 0) {
          transformedContent.push({ type: "text", text });
        }
      }

      const structured = (result as { structuredOutputText?: string })
        .structuredOutputText;
      return {
        ...result,
        content: transformedContent,
        ...(structured != null
          ? { structuredOutputText: stripInlineReasoning(structured).text }
          : {}),
      };
    },
    wrapStream: async ({ doStream }) => {
      const { stream, ...rest } = await doStream();
      const parser = createInlineReasoningParser();
      const delayedTextStarts = new Map<
        string,
        Extract<V4StreamPart, { type: "text-start" }>
      >();
      let reasoningCounter = 0;
      let activeReasoningId: string | null = null;
      const emittedTextForId = new Set<string>();

      const emitParts = (
        parts: StreamContentPart[],
        textId: string,
        controller: TransformStreamDefaultController<V4StreamPart>,
      ) => {
        for (const part of parts) {
          if (part.type === "reasoning") {
            if (activeReasoningId === null) {
              activeReasoningId = `reasoning-${reasoningCounter++}`;
              controller.enqueue({
                type: "reasoning-start",
                id: activeReasoningId,
              });
            }
            controller.enqueue({
              type: "reasoning-delta",
              id: activeReasoningId,
              delta: part.text,
            });
          } else {
            if (activeReasoningId !== null) {
              controller.enqueue({
                type: "reasoning-end",
                id: activeReasoningId,
              });
              activeReasoningId = null;
            }
            const pendingStart = delayedTextStarts.get(textId);
            if (pendingStart) {
              controller.enqueue(pendingStart);
              delayedTextStarts.delete(textId);
            }
            emittedTextForId.add(textId);
            controller.enqueue({
              type: "text-delta",
              id: textId,
              delta: part.text,
            });
          }
        }
      };

      const transformed = stream.pipeThrough(
        new TransformStream<V4StreamPart, V4StreamPart>({
          transform(chunk, controller) {
            if (chunk.type === "text-start") {
              delayedTextStarts.set(chunk.id, chunk);
              return;
            }
            if (chunk.type === "text-delta") {
              emitParts(parser.push(chunk.delta), chunk.id, controller);
              return;
            }
            if (chunk.type === "text-end") {
              emitParts(parser.flush(), chunk.id, controller);
              if (activeReasoningId !== null) {
                controller.enqueue({
                  type: "reasoning-end",
                  id: activeReasoningId,
                });
                activeReasoningId = null;
              }
              const pendingStart = delayedTextStarts.get(chunk.id);
              if (pendingStart && !emittedTextForId.has(chunk.id)) {
                delayedTextStarts.delete(chunk.id);
                return;
              }
              controller.enqueue(chunk);
              return;
            }
            controller.enqueue(chunk);
          },
        }),
      );

      return { ...rest, stream: transformed };
    },
  };
}
