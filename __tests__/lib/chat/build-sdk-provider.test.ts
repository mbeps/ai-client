import { vi } from "vitest";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { buildSdkProvider } from "@/lib/chat/build-sdk-provider";

const isBlockedUrlMock = vi.hoisted(() => vi.fn().mockResolvedValue(false));
vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: isBlockedUrlMock,
}));

const captureBaseFetch = vi.hoisted(() => ({
  fn: null as typeof fetch | null,
}));
vi.mock("@/lib/chat/stream/reasoning-normalizing-fetch", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/chat/stream/reasoning-normalizing-fetch")
    >();
  return {
    ...actual,
    createReasoningNormalizingFetch: (
      opts: Parameters<typeof actual.createReasoningNormalizingFetch>[0],
    ) => {
      captureBaseFetch.fn = opts.baseFetch ?? null;
      return actual.createReasoningNormalizingFetch(opts);
    },
  };
});

describe("buildSdkProvider", () => {
  it("builds provider with apiKey", () => {
    const provider = buildSdkProvider({
      providerName: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-test",
      headers: {},
    });
    expect(provider).toBeDefined();
  });

  it("throws when apiKey missing and requiresKey is true (default)", () => {
    expect(() =>
      buildSdkProvider({
        providerName: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: null,
        headers: {},
      }),
    ).toThrow(ProviderNotConfiguredError);
  });

  it("throws when apiKey missing and requiresKey explicitly true", () => {
    expect(() =>
      buildSdkProvider({
        providerName: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: null,
        headers: {},
        requiresKey: true,
      }),
    ).toThrow(ProviderNotConfiguredError);
  });

  it("does not throw for keyless provider (requiresKey=false)", () => {
    const provider = buildSdkProvider({
      providerName: "ollama",
      baseUrl: "http://localhost:11434/v1",
      apiKey: null,
      headers: {},
      requiresKey: false,
    });
    expect(provider).toBeDefined();
  });

  it("wraps .chat(modelId) and default provider(modelId) with inline reasoning middleware", async () => {
    const provider = buildSdkProvider({
      providerName: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-test",
      headers: {},
    });
    const chatModel = provider.chat("gpt-4o");
    const defaultModel = provider("gpt-4o");
    expect(chatModel.specificationVersion).toBe("v4");
    expect(chatModel.modelId).toBe("gpt-4o");
    expect(defaultModel.specificationVersion).toBe("v4");
    expect(defaultModel.modelId).toBe("gpt-4o");
  });

  it("strips synthetic Bearer not-required header when keyless", async () => {
    let capturedAuth: string | null = "initial";
    const provider = buildSdkProvider({
      providerName: "ollama",
      baseUrl: "http://localhost:11434/v1",
      apiKey: null,
      requiresKey: false,
      headers: {},
      fetch: async (_input, init) => {
        capturedAuth = new Headers(init?.headers).get("authorization");
        return new Response(
          JSON.stringify({
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "hi" },
                finish_reason: "stop",
              },
            ],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      },
    });
    const model = provider.chat("llama3");
    await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
    });
    expect(capturedAuth).toBeNull();
  });

  it("strips custom provider headers on cross-origin redirect when input.fetch is omitted", async () => {
    const capturedHeaders: Record<string, string | null> = {};
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://other-origin.example.com/v1/chat/completions" },
        }),
      )
      .mockImplementationOnce(async (_url, init) => {
        const h = new Headers(init?.headers);
        capturedHeaders["ocp-apim-subscription-key"] = h.get(
          "ocp-apim-subscription-key",
        );
        return new Response(
          JSON.stringify({
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "ok" },
                finish_reason: "stop",
              },
            ],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      });

    vi.stubGlobal("fetch", fetchMock);
    try {
      const provider = buildSdkProvider({
        providerName: "azure",
        baseUrl: "https://azure.example.com/openai/v1",
        apiKey: "sk-test",
        headers: { "Ocp-Apim-Subscription-Key": "secret-sub-key" },
      });

      const model = provider.chat("gpt-4o");
      await model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
      });

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(capturedHeaders["ocp-apim-subscription-key"]).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses fetchWithSsrfGuard directly when input.fetch is omitted and headers are empty", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "ok" },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const provider = buildSdkProvider({
        providerName: "openai",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-test",
        headers: {},
      });
      await provider.chat("gpt-4o").doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("handles omitted reqInit when keylessFetch is invoked directly", async () => {
    const innerFetch = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    buildSdkProvider({
      providerName: "ollama",
      baseUrl: "http://localhost:11434/v1",
      apiKey: null,
      requiresKey: false,
      headers: {},
      fetch: innerFetch,
    });
    expect(captureBaseFetch.fn).not.toBeNull();
    await captureBaseFetch.fn!("http://localhost:11434/v1/models");
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });
});
