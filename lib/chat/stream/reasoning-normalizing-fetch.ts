import {
  INTERNAL_THINK_CLOSE,
  INTERNAL_THINK_OPEN,
} from "@/lib/chat/stream/inline-reasoning-parser";
import type {
  ReasoningEffort,
  ReasoningEffortFormat,
} from "@/types/schemas/providers/provider-registry";

const ANTHROPIC_BUDGET_TOKENS: Record<
  Exclude<ReasoningEffort, "off">,
  number
> = {
  low: 1024,
  medium: 4096,
  high: 16384,
};

// Private PUA sentinels prevent literal "</think>" inside reasoning_content from closing the wrapper early.
const CLOSE_THINK_SSE_CHUNK = `data: {"choices":[{"index":0,"delta":{"content":"${INTERNAL_THINK_CLOSE}"}}]}\n\n`;

/**
 * Extracts structured reasoning string from a chunk delta or message object.
 *
 * @param delta - Raw delta or message payload from provider response
 * @returns Non-empty reasoning string or null
 */
export function extractReasoningFromDelta(delta: unknown): string | null {
  if (!delta || typeof delta !== "object") {
    return null;
  }

  const d = delta as Record<string, unknown>;

  if (
    typeof d.reasoning_content === "string" &&
    d.reasoning_content.length > 0
  ) {
    return d.reasoning_content;
  }

  if (typeof d.reasoning === "string" && d.reasoning.length > 0) {
    return d.reasoning;
  }

  if (Array.isArray(d.reasoning_details)) {
    const texts = d.reasoning_details
      .map((item: unknown) => {
        const entry = item as { text?: string; summary?: string } | null;
        return entry?.text ?? entry?.summary ?? "";
      })
      .filter((str: string) => typeof str === "string" && str.length > 0);
    if (texts.length > 0) {
      return texts.join("\n");
    }
  }

  return null;
}

/**
 * Transforms outgoing chat completion request JSON body with model options and reasoning configuration.
 *
 * @param rawBody - Target request body dictionary
 * @param config - Provider reasoning format and active effort options
 * @returns Transformed request body
 */
export function transformChatCompletionRequestBody(
  rawBody: Record<string, unknown>,
  config: {
    reasoningEffortFormat?: ReasoningEffortFormat;
    reasoningEffort?: ReasoningEffort;
    modelOptions?: Record<string, unknown> | null;
  },
): Record<string, unknown> {
  const transformed = {
    ...rawBody,
    ...(config.modelOptions && typeof config.modelOptions === "object"
      ? config.modelOptions
      : {}),
  };

  const format = config.reasoningEffortFormat;
  const effort = config.reasoningEffort;

  if (!format || format === "none" || !effort) {
    return transformed;
  }

  switch (format) {
    case "openai": {
      if (effort === "off") {
        delete transformed.reasoning_effort;
      } else {
        transformed.reasoning_effort = effort;
      }
      break;
    }
    case "openrouter": {
      if (effort === "off") {
        transformed.reasoning = { enabled: false };
      } else {
        transformed.reasoning = { effort };
      }
      break;
    }
    case "anthropic": {
      if (effort === "off") {
        transformed.thinking = { type: "disabled" };
      } else {
        transformed.thinking = {
          type: "enabled",
          budget_tokens: ANTHROPIC_BUDGET_TOKENS[effort],
        };
      }
      break;
    }
  }

  return transformed;
}

/**
 * Returns a copy of `headers` without `content-length` or `content-encoding`.
 *
 * @param headers - Original response headers
 * @returns Cloned headers safe for transformed response bodies
 */
function stripResponseEncodingHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  next.delete("content-length");
  next.delete("content-encoding");
  return next;
}

/**
 * Checks whether a fetch request targets an `/embeddings` endpoint.
 *
 * @param input - Fetch request input or URL
 * @returns `true` if the pathname ends with `/embeddings`
 */
function isEmbeddingsRequest(input: RequestInfo | URL): boolean {
  const rawUrl =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  try {
    return new URL(rawUrl, "http://localhost").pathname.endsWith("/embeddings");
  } catch {
    return rawUrl.includes("/embeddings");
  }
}

/**
 * Creates an intercepting fetch wrapper that normalizes outgoing reasoning parameters and incoming SSE deltas.
 *
 * @param options - Interceptor configuration
 * @returns Fetch function compatible with standard Web Fetch API
 */
export function createReasoningNormalizingFetch(options: {
  reasoningEffortFormat?: ReasoningEffortFormat;
  reasoningEffort?: ReasoningEffort;
  modelOptions?: Record<string, unknown> | null;
  baseFetch?: typeof fetch;
}) {
  const {
    reasoningEffortFormat,
    reasoningEffort,
    modelOptions,
    baseFetch = fetch,
  } = options;

  return async function reasoningNormalizingFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    if (isEmbeddingsRequest(input)) {
      return baseFetch(input, init);
    }

    const headers = new Headers(init?.headers);
    let activeEffort: ReasoningEffort | undefined = reasoningEffort;

    const effortHeader = headers.get("x-ai-client-reasoning-effort");
    if (effortHeader) {
      if (
        effortHeader === "off" ||
        effortHeader === "low" ||
        effortHeader === "medium" ||
        effortHeader === "high"
      ) {
        activeEffort = effortHeader;
      }
      headers.delete("x-ai-client-reasoning-effort");
    }

    let modifiedBody = init?.body;
    let hasStructuredResponseFormat = false;
    if (typeof modifiedBody === "string" && modifiedBody.startsWith("{")) {
      try {
        const parsedBody = JSON.parse(modifiedBody);
        hasStructuredResponseFormat = parsedBody.response_format != null;
        const transformed = transformChatCompletionRequestBody(parsedBody, {
          reasoningEffortFormat,
          reasoningEffort: activeEffort,
          modelOptions,
        });
        modifiedBody = JSON.stringify(transformed);
      } catch {
        // Leave body intact if JSON parsing fails
      }
    }

    const modifiedInit: RequestInit = {
      ...init,
      headers,
      body: modifiedBody,
    };

    const response = await baseFetch(input, modifiedInit);

    if (!response.ok || !response.body) {
      return response;
    }

    const contentType = response.headers.get("content-type") || "";

    if (contentType.includes("text/event-stream")) {
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let isReasoningOpen = false;
      let lineBuffer = "";

      const processBlock = (
        block: string,
        controller: TransformStreamDefaultController<Uint8Array>,
      ) => {
        if (!block.trim()) return;

        const dataLine = block
          .split(/\r?\n/)
          .find((l) => l.startsWith("data: "));
        if (!dataLine) {
          controller.enqueue(encoder.encode(`${block}\n\n`));
          return;
        }

        const dataStr = dataLine.slice(6).trim();
        if (dataStr === "[DONE]") {
          if (isReasoningOpen) {
            controller.enqueue(encoder.encode(CLOSE_THINK_SSE_CHUNK));
            isReasoningOpen = false;
          }
          controller.enqueue(encoder.encode(`${block}\n\n`));
          return;
        }

        try {
          const parsed = JSON.parse(dataStr);
          const delta = parsed.choices?.[0]?.delta;

          if (delta) {
            const reasoning = extractReasoningFromDelta(delta);
            if (reasoning) {
              const prefix = isReasoningOpen ? "" : INTERNAL_THINK_OPEN;
              const existingContent =
                typeof delta.content === "string" ? delta.content : "";
              if (existingContent.length > 0) {
                isReasoningOpen = false;
                delta.content = `${prefix}${reasoning}${INTERNAL_THINK_CLOSE}${existingContent}`;
              } else {
                isReasoningOpen = true;
                delta.content = `${prefix}${reasoning}`;
              }
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify(parsed)}\n\n`),
              );
              return;
            }

            if (
              isReasoningOpen &&
              Array.isArray(delta.tool_calls) &&
              delta.tool_calls.length > 0
            ) {
              controller.enqueue(encoder.encode(CLOSE_THINK_SSE_CHUNK));
              isReasoningOpen = false;
            }

            if (
              delta.content !== undefined &&
              delta.content !== null &&
              isReasoningOpen
            ) {
              delta.content = `${INTERNAL_THINK_CLOSE}${delta.content}`;
              isReasoningOpen = false;
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify(parsed)}\n\n`),
              );
              return;
            }
          }

          controller.enqueue(encoder.encode(`${block}\n\n`));
        } catch {
          controller.enqueue(encoder.encode(`${block}\n\n`));
        }
      };

      const stream = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            lineBuffer += decoder.decode(chunk, { stream: true });
            const blocks = lineBuffer.split(/\r?\n\r?\n/);
            lineBuffer = blocks.pop() as string;
            for (const block of blocks) {
              processBlock(block, controller);
            }
          },
          flush(controller) {
            lineBuffer += decoder.decode();
            if (lineBuffer.trim()) {
              for (const block of lineBuffer.split(/\r?\n\r?\n/)) {
                processBlock(block, controller);
              }
              lineBuffer = "";
            }
            if (isReasoningOpen) {
              controller.enqueue(encoder.encode(CLOSE_THINK_SSE_CHUNK));
              isReasoningOpen = false;
            }
          },
        }),
      );

      return new Response(stream, {
        status: response.status,
        statusText: response.statusText,
        headers: stripResponseEncodingHeaders(response.headers),
      });
    }

    if (
      !hasStructuredResponseFormat &&
      contentType.includes("application/json")
    ) {
      try {
        const text = await response.text();
        try {
          const parsed = JSON.parse(text);
          const message = parsed.choices?.[0]?.message;

          if (message) {
            const reasoning = extractReasoningFromDelta(message);
            if (
              reasoning &&
              typeof message.content === "string" &&
              !message.content.includes(INTERNAL_THINK_OPEN)
            ) {
              message.content = `${INTERNAL_THINK_OPEN}${reasoning}${INTERNAL_THINK_CLOSE}\n${message.content}`;
            }
          }

          return new Response(JSON.stringify(parsed), {
            status: response.status,
            statusText: response.statusText,
            headers: stripResponseEncodingHeaders(response.headers),
          });
        } catch {
          return new Response(text, {
            status: response.status,
            statusText: response.statusText,
            headers: stripResponseEncodingHeaders(response.headers),
          });
        }
      } catch {
        return response;
      }
    }

    return response;
  };
}
