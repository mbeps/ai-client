import { createOpenAI } from "@ai-sdk/openai";
import { wrapLanguageModel } from "ai";
import { createInlineReasoningMiddleware } from "@/lib/chat/stream/inline-reasoning-parser";
import { createReasoningNormalizingFetch } from "@/lib/chat/stream/reasoning-normalizing-fetch";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { fetchWithSsrfGuard } from "@/lib/network/safe-fetch";
import type {
  ReasoningEffort,
  ReasoningEffortFormat,
} from "@/types/schemas/providers/provider-registry";

/**
 * Builds an initialized OpenAI-compatible SDK provider instance.
 * Validates API key is present before initializing the provider, unless the
 * provider is explicitly keyless (`requiresKey: false`, e.g. Ollama).
 * Injects reasoning-normalizing fetch wrapper for generic reasoning stream handling.
 *
 * @param input - Provider configuration with name, baseURL, apiKey, requiresKey, headers, and reasoning traits
 * @returns Initialized OpenAI SDK provider instance
 * @throws {ProviderNotConfiguredError} When API key is missing or empty and requiresKey is not false
 * @author Maruf Bepary
 */
export function buildSdkProvider(input: {
  providerName: string;
  baseUrl: string;
  apiKey: string | null;
  requiresKey?: boolean;
  headers: Record<string, string>;
  reasoningEffortFormat?: ReasoningEffortFormat;
  reasoningEffort?: ReasoningEffort;
  modelOptions?: Record<string, unknown> | null;
  fetch?: typeof fetch;
}) {
  if (input.requiresKey !== false && !input.apiKey) {
    throw new ProviderNotConfiguredError(
      `API key not configured for provider: ${input.providerName}. Configure it in Settings → Providers.`,
    );
  }

  const isKeyless = input.requiresKey === false && !input.apiKey;
  const headerNames = Object.keys(input.headers);
  const extraStrippedHeaders =
    !input.fetch && headerNames.length > 0
      ? new Set(headerNames.map((key) => key.toLowerCase()))
      : undefined;
  const baseFetch: typeof fetch =
    input.fetch ??
    (extraStrippedHeaders
      ? (reqInput, reqInit) =>
          fetchWithSsrfGuard(reqInput, reqInit, { extraStrippedHeaders })
      : fetchWithSsrfGuard);
  const keylessFetch: typeof fetch = isKeyless
    ? async (reqInput, reqInit) => {
        const headers = new Headers(reqInit?.headers);
        if (headers.get("authorization") === "Bearer not-required") {
          headers.delete("authorization");
        }
        return baseFetch(reqInput, { ...reqInit, headers });
      }
    : baseFetch;

  const customFetch = createReasoningNormalizingFetch({
    reasoningEffortFormat: input.reasoningEffortFormat,
    reasoningEffort: input.reasoningEffort,
    modelOptions: input.modelOptions,
    baseFetch: keylessFetch,
  });

  const provider = createOpenAI({
    baseURL: input.baseUrl,
    apiKey: input.apiKey || "not-required",
    headers: input.headers,
    fetch: customFetch,
  });

  const originalChat = provider.chat.bind(provider);
  const reasoningMiddleware = createInlineReasoningMiddleware();
  const wrapChat = (modelId: Parameters<typeof originalChat>[0]) =>
    wrapLanguageModel({
      model: originalChat(modelId),
      middleware: reasoningMiddleware,
    });

  return Object.assign(wrapChat, provider, {
    chat: wrapChat,
  });
}
