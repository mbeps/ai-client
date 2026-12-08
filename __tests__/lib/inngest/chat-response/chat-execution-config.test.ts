import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUserSettingsByUserId,
  mockResolveProvider,
  mockResolveDefaultChatProvider,
  mockLoadChatContext,
  mockLoadThreadFromDb,
} = vi.hoisted(() => ({
  mockGetUserSettingsByUserId: vi.fn(),
  mockResolveProvider: vi.fn(),
  mockResolveDefaultChatProvider: vi.fn(),
  mockLoadChatContext: vi.fn(),
  mockLoadThreadFromDb: vi.fn(),
}));

vi.mock("@/lib/user/get-user-settings-by-id", () => ({
  getUserSettingsByUserId: mockGetUserSettingsByUserId,
}));
vi.mock("@/lib/chat/resolve-provider", () => ({
  resolveProvider: mockResolveProvider,
}));
vi.mock("@/lib/chat/resolve-default-chat-provider", () => ({
  resolveDefaultChatProvider: mockResolveDefaultChatProvider,
}));
vi.mock("@/lib/chat/load-chat-context", () => ({
  ChatNotFoundError: class ChatNotFoundError extends Error {},
  loadChatContext: mockLoadChatContext,
}));
vi.mock("@/lib/chat/load-thread-from-db", () => ({
  loadThreadFromDb: mockLoadThreadFromDb,
}));

import {
  buildStreamExecutionConfig,
  handleChatGenerationError,
  loadChatExecutionResources,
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

describe("loadChatExecutionResources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveProvider.mockResolvedValue({ provider: "openai" });
    mockResolveDefaultChatProvider.mockResolvedValue({ provider: "default" });
    mockLoadChatContext.mockResolvedValue({ chatRow: { id: "chat-1" } });
    mockLoadThreadFromDb.mockResolvedValue([]);
  });

  it("passes derived memoryEnabled promise to loadChatContext without dead latestQuery", async () => {
    mockGetUserSettingsByUserId.mockResolvedValueOnce({
      id: "s-1",
      userId: "user-1",
      memoryEnabled: false,
    });

    const result = await loadChatExecutionResources({
      userId: "user-1",
      chatId: "chat-1",
      userMessageId: "msg-1",
      model: "gpt-4o",
      subagentModelId: "gpt-4o-mini",
      selectedSubagentIds: ["sub-1"],
    });

    expect(result.userSettings?.memoryEnabled).toBe(false);
    expect(mockGetUserSettingsByUserId).toHaveBeenCalledTimes(1);
    expect(mockLoadChatContext).toHaveBeenCalledWith(
      "chat-1",
      "user-1",
      undefined,
      undefined,
      undefined,
      undefined,
      ["sub-1"],
      expect.any(Promise),
    );
    const passedMemoryEnabled = mockLoadChatContext.mock.calls[0][7] as Promise<boolean>;
    await expect(passedMemoryEnabled).resolves.toBe(false);
  });

  it("resolves memoryEnabled promise to true when settings is null and falls back to null on worker provider error", async () => {
    mockGetUserSettingsByUserId.mockResolvedValueOnce(null);
    mockResolveProvider.mockRejectedValueOnce(new Error("Worker model missing"));

    const result = await loadChatExecutionResources({
      userId: "user-1",
      chatId: "chat-1",
      userMessageId: "msg-1",
      subagentModelId: "bad-worker",
    });

    expect(result.workerResolved).toBeNull();
    expect(mockResolveDefaultChatProvider).toHaveBeenCalledWith("user-1");
    const passedMemoryEnabled = mockLoadChatContext.mock.calls[0][7] as Promise<boolean>;
    await expect(passedMemoryEnabled).resolves.toBe(true);
  });

  it("catches settings rejection on derived memoryEnabled promise without unhandled rejection", async () => {
    mockGetUserSettingsByUserId.mockRejectedValueOnce(new Error("DB down"));

    await expect(
      loadChatExecutionResources({
        userId: "user-1",
        chatId: "chat-1",
        userMessageId: "msg-1",
      }),
    ).rejects.toThrow("DB down");

    const passedMemoryEnabled = mockLoadChatContext.mock.calls[0][7] as Promise<boolean>;
    await expect(passedMemoryEnabled).resolves.toBe(false);
  });
});
