import { describe, expect, it, vi } from "vitest";
import {
  buildStreamExecutionConfig,
  handleChatGenerationError,
} from "@/lib/inngest/chat-response/chat-execution-config";

describe("buildStreamExecutionConfig", () => {
  const fakeChatMethod = vi.fn((modelId: string) => `model:${modelId}`);
  const fakeResolved = {
    sdkProvider: {
      chat: fakeChatMethod,
    },
  };

  it("builds stream execution config without reasoning headers when effort is omitted", () => {
    const config = buildStreamExecutionConfig({
      resolved: fakeResolved,
      resolvedModelId: "gpt-4o",
      abortSignal: new AbortController().signal,
      systemPrompt: "You are helpful",
      finalMessages: [],
      hasAnyTools: false,
      maxSteps: 10,
    });

    expect(config.model).toBe("model:gpt-4o");
    expect(config.headers).toBeUndefined();
    expect(config.instructions).toBe("You are helpful");
    expect(config.tools).toBeUndefined();
    expect(config.stopWhen).toBeUndefined();
  });

  it("injects x-ai-client-reasoning-effort header when reasoningEffort is provided", () => {
    const config = buildStreamExecutionConfig({
      resolved: fakeResolved,
      resolvedModelId: "o3-mini",
      abortSignal: new AbortController().signal,
      systemPrompt: "Think carefully",
      finalMessages: [],
      hasAnyTools: true,
      allTools: { some_tool: {} },
      maxSteps: 15,
      reasoningEffort: "high",
    });

    expect(config.model).toBe("model:o3-mini");
    expect(config.headers).toEqual({
      "x-ai-client-reasoning-effort": "high",
    });
    expect(config.tools).toEqual({ some_tool: {} });
    expect(config.stopWhen).toBeDefined();
  });
});

describe("handleChatGenerationError", () => {
  it("masks INTERNAL error messages instead of leaking raw error.message", async () => {
    const emit = vi.fn().mockResolvedValue(undefined);
    const err = new Error("SELECT * FROM secret_table failed");
    await expect(
      handleChatGenerationError(
        err,
        new AbortController().signal,
        "chat-1",
        emit,
      ),
    ).rejects.toThrow("SELECT * FROM secret_table failed");

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        code: "INTERNAL",
        message: expect.stringMatching(/^Something went wrong\. \(Ref: /),
      }),
    );
  });
});
