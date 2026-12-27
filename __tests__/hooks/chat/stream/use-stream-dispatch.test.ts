import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Attachment } from "@/types/attachment/attachment";
import type { StreamResponseExecutionParams } from "@/types/hooks/chat/stream/use-stream-types";

const {
  mockPersistMessage,
  mockProcessAttachments,
  mockToastError,
  mockFetch,
} = vi.hoisted(() => ({
  mockPersistMessage: vi.fn(),
  mockProcessAttachments: vi.fn(),
  mockToastError: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("@/actions/chats/persist-message", () => ({
  persistMessage: mockPersistMessage,
}));

vi.mock("@/lib/chat/attachments/process-attachments", () => ({
  processAttachments: mockProcessAttachments,
}));

vi.mock("sonner", () => ({
  toast: { error: mockToastError },
}));

vi.mock("@/lib/logger", () => {
  const mockLog = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
  return { getLogger: vi.fn(() => mockLog), logger: mockLog };
});

import { executeStreamResponse } from "@/hooks/chat/stream/use-stream-dispatch";

function makeAttachment(id: string, key = ""): Attachment {
  return {
    id,
    name: `${id}.txt`,
    mimeType: "text/plain",
    size: 120,
    dataUrl: "data:text/plain;base64,aGVsbG8=",
    key,
  };
}

function makeParams(
  overrides: Partial<StreamResponseExecutionParams> = {},
): StreamResponseExecutionParams {
  return {
    chatId: "chat-1",
    userMsgId: "msg-1",
    parentId: null,
    content: "Hello",
    model: "openai/gpt-4o",
    attachments: [],
    selectedServerIds: [],
    selectedTools: [],
    selectedSkillIds: [],
    selectedKbIds: [],
    selectedPromptIds: [],
    selectedAssistantId: null,
    subagentsEnabled: false,
    subagentModelId: undefined,
    subagentIds: [],
    reasoningEffort: undefined,
    approvalMode: undefined,
    refs: {
      pendingRef: { current: { userMessageId: null, model: "", startTime: 0 } },
      lastChunkTimeRef: { current: 0 },
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      assistantMessageIdRef: { current: null },
      activeToolCallsRef: { current: [] },
      stoppedRef: { current: false },
      rejoinedRef: { current: false },
      checkedChatIdRef: { current: null },
      awaitingApprovalRef: { current: false },
    },
    addMessage: vi.fn(),
    updateMessageAttachments: vi.fn(),
    resetStreamingState: vi.fn(),
    setIsStreaming: vi.fn(),
    setChatNotFound: vi.fn(),
    handleApiError: vi.fn(() => false),
    ...overrides,
  };
}

describe("executeStreamResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockFetch);
    mockPersistMessage.mockResolvedValue({ ok: true, value: {} });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
  });

  it("reconciles optimistic attachments to empty array when all uploads fail (QA2-01)", async () => {
    const updateMessageAttachments = vi.fn();
    mockProcessAttachments.mockResolvedValueOnce([]);
    const params = makeParams({
      attachments: [makeAttachment("att-1")],
      updateMessageAttachments,
    });

    const result = await executeStreamResponse(params);

    expect(result).toBe(true);
    expect(updateMessageAttachments).toHaveBeenCalledWith(
      "chat-1",
      "msg-1",
      [],
    );
    expect(params.refs.pendingRef.current.dispatched).toBe(true);
  });

  it("reconciles optimistic attachments to partial uploaded subset", async () => {
    const updateMessageAttachments = vi.fn();
    const uploaded = [makeAttachment("att-2", "attachments/u/att-2.txt")];
    mockProcessAttachments.mockResolvedValueOnce(uploaded);
    const params = makeParams({
      attachments: [makeAttachment("att-1"), makeAttachment("att-2")],
      updateMessageAttachments,
    });

    await executeStreamResponse(params);

    expect(updateMessageAttachments).toHaveBeenCalledWith(
      "chat-1",
      "msg-1",
      uploaded,
    );
  });

  it("skips attachment reconciliation when message has no attachments", async () => {
    const updateMessageAttachments = vi.fn();
    mockProcessAttachments.mockResolvedValueOnce([]);
    const params = makeParams({ attachments: [], updateMessageAttachments });

    await executeStreamResponse(params);

    expect(updateMessageAttachments).not.toHaveBeenCalled();
  });

  it("handles persistMessage failure (res.ok = false and thrown)", async () => {
    mockPersistMessage.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    const params = makeParams();

    expect(await executeStreamResponse(params)).toBe(false);
    expect(params.setChatNotFound).toHaveBeenCalledWith(true);

    mockPersistMessage.mockRejectedValueOnce(new Error("Offline"));
    const params2 = makeParams();
    expect(await executeStreamResponse(params2)).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to save message. Please check your connection.",
    );
  });

  it("handles /api/chat non-ok response and fetch errors", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Boom" }),
    });
    mockProcessAttachments.mockResolvedValueOnce([]);
    const params = makeParams();
    expect(await executeStreamResponse(params)).toBe(true);
    expect(params.setIsStreaming).toHaveBeenLastCalledWith(false);
    expect(mockToastError).toHaveBeenCalledWith("Boom");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({}),
    });
    mockProcessAttachments.mockResolvedValueOnce([]);
    await executeStreamResponse(makeParams());
    expect(mockToastError).toHaveBeenCalledWith("Failed to generate response");

    mockFetch.mockRejectedValueOnce(new Error("Network fail"));
    mockProcessAttachments.mockResolvedValueOnce([]);
    await executeStreamResponse(makeParams());
    expect(mockToastError).toHaveBeenCalledWith("Network fail");

    mockFetch.mockRejectedValueOnce({ message: "Obj error" });
    mockProcessAttachments.mockResolvedValueOnce([]);
    await executeStreamResponse(makeParams());
    expect(mockToastError).toHaveBeenCalledWith("Obj error");

    mockFetch.mockRejectedValueOnce("raw");
    mockProcessAttachments.mockResolvedValueOnce([]);
    await executeStreamResponse(makeParams());
    expect(mockToastError).toHaveBeenCalledWith("Failed to generate response");
  });

  it("suppresses toast when handleApiError handles /api/chat failure", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => {
        throw new Error("bad json");
      },
    });
    mockProcessAttachments.mockResolvedValueOnce([]);
    const handleApiError = vi.fn(() => true);
    await executeStreamResponse(makeParams({ handleApiError }));
    expect(mockToastError).not.toHaveBeenCalled();

    mockFetch.mockRejectedValueOnce(new Error("handled"));
    mockProcessAttachments.mockResolvedValueOnce([]);
    await executeStreamResponse(makeParams({ handleApiError }));
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
