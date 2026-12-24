import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  extractActiveStreamingCitations,
  scrollElementToBottom,
  useChatMessageActions,
} from "@/components/chat/use-chat-message-actions";
import type { Chat } from "@/types/chat/chat";

const chat = {
  currentLeafId: "answer",
  messages: {
    question: {
      id: "question",
      role: "user",
      content: "Original question",
      parentId: null,
      attachments: [],
      childrenIds: ["answer"],
    },
    answer: {
      id: "answer",
      role: "assistant",
      content: "Answer",
      parentId: "question",
      childrenIds: [],
    },
  },
} as unknown as Chat;

const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
  },
}));

describe("useChatMessageActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a chat before sending and forwards the resolved ID", async () => {
    const ensureChatId = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("new-chat");
    const streamResponse = vi.fn().mockResolvedValue(false);
    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "",
        streamResponse,
        ensureChatId,
        deleteMessageDb: vi.fn(),
        setCurrentLeafDb: vi.fn(),
      }),
    );

    expect(await result.current.handleSend("Hello")).toBe(false);
    expect(streamResponse).not.toHaveBeenCalled();
    expect(await result.current.handleSend("Hello")).toBe(false);
    expect(ensureChatId).toHaveBeenCalledWith("Hello", [], undefined, false);
    expect(streamResponse.mock.calls[0].slice(-1)).toEqual(["new-chat"]);
    expect(streamResponse.mock.calls[0].slice(1, 5)).toEqual([
      "Hello",
      null,
      [],
      "",
    ]);
  });

  it("sends from the current leaf, edits from the parent, and navigates to the deepest sibling leaf", async () => {
    const streamResponse = vi.fn().mockResolvedValue(true);
    const setCurrentLeafDb = vi.fn();
    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "chat-1",
        chat,
        streamResponse,
        deleteMessageDb: vi.fn(),
        setCurrentLeafDb,
      }),
    );
    expect(await result.current.handleSend("Follow-up")).toBe(true);
    expect(streamResponse.mock.calls[0].slice(1, 3)).toEqual([
      "Follow-up",
      "answer",
    ]);
    await result.current.handleEdit("question", "Edited", [], "model", [], []);
    expect(streamResponse.mock.calls[1].slice(1, 5)).toEqual([
      "Edited",
      null,
      [],
      "model",
    ]);
    await result.current.handleEdit("missing", "Edited", [], "model", [], []);
    await result.current.handleRegenerate("missing");
    expect(streamResponse).toHaveBeenCalledTimes(2);
    await result.current.handleRegenerate("answer");
    expect(streamResponse.mock.calls[2].slice(1, 5)).toEqual([
      "Original question",
      null,
      [],
      "",
    ]);
    result.current.handleNavigateBranch("question");
    expect(setCurrentLeafDb).toHaveBeenCalledWith("chat-1", "answer");
  });

  it("does not navigate without a loaded chat", () => {
    const setCurrentLeafDb = vi.fn();
    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "",
        streamResponse: vi.fn(),
        deleteMessageDb: vi.fn(),
        setCurrentLeafDb,
      }),
    );
    result.current.handleNavigateBranch("missing");
    expect(setCurrentLeafDb).not.toHaveBeenCalled();
  });

  it("blocks message mutations and branch navigation during streaming", async () => {
    const streamResponse = vi.fn();
    const deleteMessageDb = vi.fn();
    const setCurrentLeafDb = vi.fn();
    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "chat-1",
        chat,
        isStreaming: true,
        streamResponse,
        deleteMessageDb,
        setCurrentLeafDb,
      }),
    );
    await result.current.handleEdit("question", "Edited", [], "model", [], []);
    await result.current.handleRegenerate("answer");
    result.current.handleDelete("answer");
    result.current.handleNavigateBranch("question");
    expect(streamResponse).not.toHaveBeenCalled();
    expect(deleteMessageDb).not.toHaveBeenCalled();
    expect(setCurrentLeafDb).not.toHaveBeenCalled();
  });

  it("forwards the optimistic insertion callback to the stream", async () => {
    const streamResponse = vi.fn().mockResolvedValue(true);
    const onOptimisticMessage = vi.fn();
    const { result } = renderHook(() => useChatMessageActions({
      chatId: "chat-1", isStreaming: false, streamResponse,
      deleteMessageDb: vi.fn(), setCurrentLeafDb: vi.fn(),
    }));
    await act(async () => {
      await result.current.handleSend("hello", [], "model", [], [], undefined,
        undefined, [], [], undefined, undefined, undefined, undefined, undefined,
        onOptimisticMessage);
    });
    expect(streamResponse.mock.calls[0][17]).toBe(onOptimisticMessage);
  });

  it("catches rejected deleteMessageDb promises and shows an error toast", async () => {
    const deleteMessageDb = vi
      .fn()
      .mockRejectedValueOnce(new Error("Delete failed"))
      .mockRejectedValueOnce(new Error())
      .mockRejectedValueOnce("non-error");

    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "chat-1",
        isStreaming: false,
        streamResponse: vi.fn(),
        deleteMessageDb,
        setCurrentLeafDb: vi.fn(),
      }),
    );

    await act(async () => {
      result.current.handleDelete("msg-1");
    });
    expect(mockToastError).toHaveBeenCalledWith("Delete failed");

    await act(async () => {
      result.current.handleDelete("msg-2");
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to delete message");
    await act(async () => result.current.handleDelete("msg-3"));
    expect(mockToastError).toHaveBeenLastCalledWith("Failed to delete message");
  });
});

it("scrolls the viewport when present and otherwise scrolls the container", () => {
  const container = document.createElement("div");
  Object.defineProperty(container, "scrollHeight", { value: 50 });
  scrollElementToBottom(null);
  scrollElementToBottom(container);
  expect(container.scrollTop).toBe(50);

  const viewport = document.createElement("div");
  viewport.setAttribute("data-radix-scroll-area-viewport", "");
  Object.defineProperty(viewport, "scrollHeight", { value: 100 });
  container.append(viewport);
  scrollElementToBottom(container);
  expect(viewport.scrollTop).toBe(100);
});

it("ignores pending, unrelated and empty tool results when extracting citations", () => {
  expect(extractActiveStreamingCitations([])).toEqual([]);
  expect(
    extractActiveStreamingCitations([
      {
        toolCallId: "pending",
        toolName: "search_knowledge_base",
        status: "calling",
      },
      {
        toolCallId: "unrelated",
        toolName: "calculator",
        status: "complete",
        result: 42,
      },
      {
        toolCallId: "empty",
        toolName: "search_knowledge_base",
        status: "complete",
      },
      {
        toolCallId: "no-matches",
        toolName: "search_knowledge_base",
        status: "complete",
        result: [],
      },
    ]),
  ).toEqual([]);
});
