import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ChatForkNode } from "@/types/chat/chat-fork";

const mockGetChatForks = vi.hoisted(() => vi.fn());

vi.mock("@/actions/chats/get-chat-forks", () => ({
  getChatForks: mockGetChatForks,
}));

import { useChatForks } from "@/components/chat/use-chat-forks";

const ROOT: ChatForkNode = {
  id: "root",
  title: "Root",
  projectId: null,
  agentId: null,
  forkedFromChatId: null,
  forkedFromMessageId: null,
  forkGroupId: "grp-1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const CHILD: ChatForkNode = {
  id: "child",
  title: "Child",
  projectId: null,
  agentId: null,
  forkedFromChatId: "root",
  forkedFromMessageId: "msg-1",
  forkGroupId: "grp-1",
  createdAt: new Date("2026-01-01T01:00:00Z"),
  updatedAt: new Date("2026-01-01T01:00:00Z"),
};

describe("useChatForks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips fetching for empty chatId or workflow chats", () => {
    const { result, rerender } = renderHook(
      ({ chatId, isWorkflow }) => useChatForks(chatId, null, isWorkflow),
      { initialProps: { chatId: "", isWorkflow: false } },
    );

    expect(result.current.forks).toEqual([]);
    expect(result.current.forkCountByMessageId.size).toBe(0);
    expect(result.current.parentFork).toBeNull();
    expect(mockGetChatForks).not.toHaveBeenCalled();

    rerender({ chatId: "wf-chat", isWorkflow: true });
    expect(mockGetChatForks).not.toHaveBeenCalled();
  });

  it("loads forks, derives fork counts, and resolves parentFork", async () => {
    mockGetChatForks.mockResolvedValue(ok([ROOT, CHILD]));

    const { result, rerender } = renderHook(
      ({ chatId, parentId }) => useChatForks(chatId, parentId, false),
      { initialProps: { chatId: "root", parentId: null as string | null } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.forks).toEqual([ROOT, CHILD]);
    expect(result.current.forkCountByMessageId.get("msg-1")).toBe(1);
    expect(result.current.parentFork).toBeNull();

    rerender({ chatId: "child", parentId: "root" });
    await waitFor(() => expect(result.current.parentFork).toEqual(ROOT));
  });

  it("handles server errors and thrown rejections and supports refreshForks", async () => {
    mockGetChatForks.mockResolvedValueOnce(
      fail({ code: ERROR_CODE.INTERNAL, message: "Boom" }),
    );

    const { result } = renderHook(() => useChatForks("root", null, false));
    await waitFor(() => expect(result.current.error).toBe("Boom"));

    mockGetChatForks.mockRejectedValueOnce(new Error("Network"));
    act(() => result.current.refreshForks());
    await waitFor(() =>
      expect(result.current.error).toBe("Failed to load forks"),
    );

    mockGetChatForks.mockResolvedValueOnce(ok([ROOT]));
    act(() => result.current.refreshForks());
    await waitFor(() => {
      expect(result.current.error).toBeNull();
      expect(result.current.forks).toEqual([ROOT]);
    });
  });

  it("ignores stale responses after unmount", async () => {
    let resolveFn: (val: unknown) => void = () => {};
    mockGetChatForks.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFn = resolve;
        }),
    );

    const { unmount } = renderHook(() => useChatForks("root", null, false));
    unmount();
    resolveFn(ok([ROOT]));
    // No state update error should be thrown
  });
});
