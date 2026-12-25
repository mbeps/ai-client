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

import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import { ChatNotFoundError } from "@/lib/chat/load-chat-context";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import { buildStreamExecutionConfig } from "@/lib/inngest/chat-response/chat-execution-config/build-stream-execution-config";
import { extractFileAttachments } from "@/lib/inngest/chat-response/chat-execution-config/extract-file-attachments";
import { handleChatGenerationError } from "@/lib/inngest/chat-response/chat-execution-config/handle-chat-generation-error";
import { isAbortError } from "@/lib/inngest/chat-response/chat-execution-config/is-abort-error";
import { loadChatExecutionResources } from "@/lib/inngest/chat-response/chat-execution-config/load-chat-execution-resources";
import { resolveOrchestratorMaxSteps } from "@/lib/inngest/chat-response/chat-execution-config/resolve-orchestrator-max-steps";
import { validateModelCapabilities } from "@/lib/inngest/chat-response/chat-execution-config/validate-model-capabilities";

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
    expect(config.toolApproval).toBeUndefined();
  });

  it("includes toolApproval and experimental_toolApprovalSecret when provided", () => {
    const config = buildStreamExecutionConfig({
      resolved: fakeResolved,
      resolvedModelId: "gpt-4o",
      abortSignal: new AbortController().signal,
      systemPrompt: "Prompt",
      finalMessages: [],
      hasAnyTools: true,
      maxSteps: 5,
      toolApproval: { run_query: "ask" },
      experimental_toolApprovalSecret: "secret-123",
    });

    expect(config.toolApproval).toEqual({ run_query: "ask" });
    expect(config.experimental_toolApprovalSecret).toBe("secret-123");
  });
});

describe("validateModelCapabilities", () => {
  it("accepts all INTERNAL_TOOL_NAMES and internal:tool:* IDs on non-tool-calling models", () => {
    expect(() =>
      validateModelCapabilities({
        isToolCallingModel: false,
        hasExternalMcpTools: false,
        selectedTools: [
          "internal:tool:manage_artifact",
          ...Array.from(INTERNAL_TOOL_NAMES),
        ],
        thread: [],
        capVision: true,
      }),
    ).not.toThrow();
  });

  it("throws ToolsNotSupportedError when non-tool-calling model has external MCP tool or hasExternalMcpTools", () => {
    expect(() =>
      validateModelCapabilities({
        isToolCallingModel: false,
        hasExternalMcpTools: false,
        selectedTools: ["srv-1:tool:fetch_data"],
        thread: [],
        capVision: true,
      }),
    ).toThrow(ToolsNotSupportedError);

    expect(() =>
      validateModelCapabilities({
        isToolCallingModel: false,
        hasExternalMcpTools: true,
        selectedTools: [],
        thread: [],
        capVision: true,
      }),
    ).toThrow(ToolsNotSupportedError);
  });

  it("allows external MCP tools on tool-calling models and throws VisionNotSupportedError when images lack vision support", () => {
    expect(() =>
      validateModelCapabilities({
        isToolCallingModel: true,
        hasExternalMcpTools: true,
        selectedTools: ["srv-1:tool:fetch_data"],
        thread: [],
        capVision: false,
      }),
    ).not.toThrow();

    expect(() =>
      validateModelCapabilities({
        isToolCallingModel: true,
        hasExternalMcpTools: false,
        thread: [
          {
            role: "user",
            content: "Look at this",
            attachments: [
              {
                name: "photo.png",
                key: "k1",
                type: "image",
                mimeType: "image/png",
              },
            ],
          } as any,
        ],
        capVision: false,
      }),
    ).toThrow(VisionNotSupportedError);
  });
});

describe("isAbortError, extractFileAttachments, and resolveOrchestratorMaxSteps", () => {
  it("classifies abort errors accurately", () => {
    const active = new AbortController().signal;
    const abortedController = new AbortController();
    abortedController.abort();

    const timeoutErr = new Error("timed out");
    timeoutErr.name = "TimeoutError";
    expect(isAbortError(timeoutErr, abortedController.signal)).toBe(false);

    const abortedRespErr = new Error("response aborted");
    abortedRespErr.name = "ResponseAborted";
    expect(isAbortError(abortedRespErr, abortedController.signal)).toBe(false);

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    expect(isAbortError(abortErr, active)).toBe(true);
    expect(isAbortError(new Error("other"), abortedController.signal)).toBe(true);
    expect(isAbortError(new Error("other"), active)).toBe(false);
  });

  it("extracts non-empty file attachments across thread messages", () => {
    const files = extractFileAttachments([
      {},
      {
        attachments: [
          { name: "a.pdf", key: "key-a", type: "document" },
          { name: "empty.txt", key: "", type: "document" },
        ],
      },
    ]);
    expect(files).toEqual([{ name: "a.pdf", key: "key-a", type: "document" }]);
  });

  it("computes orchestrator max steps", () => {
    expect(resolveOrchestratorMaxSteps(false)).toBeGreaterThan(0);
    expect(resolveOrchestratorMaxSteps(true)).toBeGreaterThanOrEqual(20);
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

  it("returns early without emitting on abort or chat-not-found errors, and handles non-Error throws", async () => {
    const emit = vi.fn().mockResolvedValue(undefined);
    const aborted = new AbortController();
    aborted.abort();

    await expect(
      handleChatGenerationError(new Error("aborted"), aborted.signal, "c-1", emit),
    ).resolves.toBeUndefined();

    await expect(
      handleChatGenerationError(
        new ChatNotFoundError("missing"),
        new AbortController().signal,
        "c-1",
        emit,
      ),
    ).resolves.toBeUndefined();

    await expect(
      handleChatGenerationError(
        { code: "CHAT_NOT_FOUND" },
        new AbortController().signal,
        "c-1",
        emit,
      ),
    ).resolves.toBeUndefined();

    await expect(
      handleChatGenerationError(
        new AppException({ code: ERROR_CODE.NOT_FOUND, message: "Not found" }),
        new AbortController().signal,
        "c-1",
        emit,
      ),
    ).resolves.toBeUndefined();

    expect(emit).not.toHaveBeenCalled();

    await expect(
      handleChatGenerationError(
        "raw-string-error",
        new AbortController().signal,
        "c-1",
        emit,
      ),
    ).rejects.toBe("raw-string-error");
    expect(emit).toHaveBeenCalledTimes(1);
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
      undefined,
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
