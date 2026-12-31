import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractActiveStreamingCitations, scrollElementToBottom, useChatMessageActions } from "@/components/chat/use-chat-message-actions";

import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";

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
  });
});

describe("message routing and streaming guards", () => {
  const prompt: Message = {
    id: "user", role: "user", content: "Summarize this", parentId: null,
    childrenIds: ["answer"], createdAt: new Date(0),
    metadata: JSON.stringify({ model: "model", selectedKbIds: ["docs"] }),
  };
  const answer: Message = {
    ...prompt, id: "answer", role: "assistant", content: "Summary", parentId: prompt.id,
    childrenIds: [], metadata: null,
  };
  const chat: Chat = {
    id: "chat-1", title: "Test", currentLeafId: answer.id, updatedAt: new Date(0),
    messages: { [prompt.id]: prompt, [answer.id]: answer },
  };

  it("does not begin a stream when draft creation fails, then uses a successful draft's ID", async () => {
    const ensureChatId = vi.fn().mockResolvedValueOnce(null).mockResolvedValue("new-chat");
    const streamResponse = vi.fn().mockResolvedValueOnce(false);
    const { result } = renderHook(() => useChatMessageActions({
      chatId: "", ensureChatId, streamResponse,
      deleteMessageDb: vi.fn(), setCurrentLeafDb: vi.fn(),
    }));

    expect(await result.current.handleSend("first")).toBe(false);
    expect(streamResponse).not.toHaveBeenCalled();
    expect(await result.current.handleSend("second")).toBe(false);
    expect(ensureChatId).toHaveBeenLastCalledWith("second", [], undefined, false);
    expect(streamResponse.mock.calls[0].slice(1, 3)).toEqual(["second", null]);
    expect(streamResponse.mock.calls[0][16]).toBe("new-chat");

    streamResponse.mockResolvedValueOnce(true);
    expect(await result.current.handleSend("accepted")).toBe(true);
  });

  it("uses the existing leaf without creating or overriding the chat", async () => {
    const ensureChatId = vi.fn();
    const streamResponse = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useChatMessageActions({
      chatId: chat.id, chat, ensureChatId, streamResponse,
      deleteMessageDb: vi.fn(), setCurrentLeafDb: vi.fn(),
    }));
    expect(await result.current.handleSend("follow-up")).toBe(true);
    expect(ensureChatId).not.toHaveBeenCalled();
    expect(streamResponse.mock.calls[0][2]).toBe(answer.id);
    expect(streamResponse.mock.calls[0]).toHaveLength(16);
  });

  it("routes edits and retries to the original prompt branch", async () => {
    const streamResponse = vi.fn().mockResolvedValue(true);
    const setCurrentLeafDb = vi.fn();
    const deleteMessageDb = vi.fn();
    const { result, rerender } = renderHook(({ isStreaming, chat }: { isStreaming: boolean; chat?: Chat }) => useChatMessageActions({
      chatId: "chat-1", chat, isStreaming, streamResponse, deleteMessageDb, setCurrentLeafDb,
    }), { initialProps: { isStreaming: false, chat } });

    await result.current.handleEdit("missing", "Edit", [], "model", [], []);
    await result.current.handleRegenerate(prompt.id);
    expect(streamResponse).not.toHaveBeenCalled();

    await result.current.handleEdit(prompt.id, "Edit", [], "model", ["server"], ["tool"]);
    expect(streamResponse.mock.calls[0].slice(1, 7)).toEqual(["Edit", null, [], "model", ["server"], ["tool"]]);

    await result.current.handleRegenerate(answer.id);
    expect(streamResponse.mock.calls[1].slice(1, 5)).toEqual(["Summarize this", null, undefined, "model"]);
    expect(streamResponse.mock.calls[1][9]).toEqual(["docs"]);

    result.current.handleNavigateBranch(prompt.id);
    expect(setCurrentLeafDb).toHaveBeenCalledExactlyOnceWith(chat.id, answer.id);
    rerender({ chat: undefined, isStreaming: false });
    result.current.handleNavigateBranch(prompt.id);
    expect(setCurrentLeafDb).toHaveBeenCalledOnce();

    rerender({ chat, isStreaming: true });
    await result.current.handleEdit(prompt.id, "Ignored", [], "model", [], []);
    await result.current.handleRegenerate(answer.id);
    result.current.handleNavigateBranch(prompt.id);
    result.current.handleDelete(answer.id);
    expect(streamResponse).toHaveBeenCalledTimes(2);
    expect(setCurrentLeafDb).toHaveBeenCalledOnce();
    expect(deleteMessageDb).not.toHaveBeenCalled();
  });
});

it("scrolls the Radix viewport, or the container if the viewport is absent", () => {
  const container = document.createElement("div");
  const viewport = document.createElement("div");
  viewport.setAttribute("data-radix-scroll-area-viewport", "");
  Object.defineProperty(container, "scrollHeight", { value: 250 });
  Object.defineProperty(viewport, "scrollHeight", { value: 400 });
  container.appendChild(viewport);
  scrollElementToBottom(null);
  scrollElementToBottom(container);
  expect(viewport.scrollTop).toBe(400);
  expect(container.scrollTop).toBe(0);
  viewport.remove();
  scrollElementToBottom(container);
  expect(container.scrollTop).toBe(250);
});

it("only collects citations from completed knowledgebase searches with results", () => {
  const search = {
    toolCallId: "search", toolName: "search_knowledge_base", status: "complete" as const,
    result: { results: [{ id: "doc", title: "Reference", score: 0.95 }] },
  };
  expect(extractActiveStreamingCitations([])).toEqual([]);
  expect(extractActiveStreamingCitations([
    { ...search, toolCallId: "pending", status: "calling" },
    { ...search, toolCallId: "empty", result: undefined },
    { ...search, toolCallId: "other", toolName: "other" },
    search,
  ])).toEqual([expect.objectContaining({ id: "doc", title: "Reference" })]);
});
