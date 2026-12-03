import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { buildSdkProvider } from "@/lib/chat/build-sdk-provider";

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
});
