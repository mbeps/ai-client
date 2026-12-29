import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLazyChatCreation } from "@/components/chat/use-lazy-chat-creation";
import { ROUTES } from "@/config/routes";
import {
  NEW_CHAT_TOOLS_KEY,
  useChatToolsStore,
} from "@/lib/store/use-chat-tools-store";

const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: { error: mockToastError },
}));

describe("useLazyChatCreation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatToolsStore.setState({
      toolsByChat: { [NEW_CHAT_TOOLS_KEY]: ["internal:tool:manage_artifact"] },
      approvalModeByChat: {},
    });
  });

  it("returns activeChatId immediately when already present", async () => {
    const createChatDb = vi.fn();
    const setKnowledgebaseDb = vi.fn();
    const onChatCreated = vi.fn();

    const { result } = renderHook(() =>
      useLazyChatCreation({
        activeChatId: "chat-existing",
        createChatDb,
        setKnowledgebaseDb,
        onChatCreated,
      }),
    );

    const id = await result.current("Hello", []);
    expect(id).toBe("chat-existing");
    expect(createChatDb).not.toHaveBeenCalled();
  });

  it("shows toast error and returns null when content, prompts, and attachments are empty", async () => {
    const { result } = renderHook(() =>
      useLazyChatCreation({
        activeChatId: null,
        createChatDb: vi.fn(),
        setKnowledgebaseDb: vi.fn(),
        onChatCreated: vi.fn(),
      }),
    );

    const id = await result.current("   ", [], [], false);
    expect(id).toBeNull();
    expect(mockToastError).toHaveBeenCalledWith(
      "Please enter a message before sending.",
    );
  });

  it("creates chat, assigns KB, transfers tools, updates history, and deduplicates concurrent calls", async () => {
    let resolveCreate!: (result: { ok: true; value: string }) => void;
    const createChatDb = vi.fn(
      () =>
        new Promise<{ ok: true; value: string }>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const setKnowledgebaseDb = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const onChatCreated = vi.fn();
    const pushStateSpy = vi.spyOn(window.history, "pushState");

    const { result } = renderHook(() =>
      useLazyChatCreation({
        activeChatId: null,
        createChatDb,
        setKnowledgebaseDb,
        onChatCreated,
      }),
    );

    let p1!: Promise<string | null>;
    let p2!: Promise<string | null>;
    await act(async () => {
      p1 = result.current("  Build a dashboard  ", ["kb-1"]);
      p2 = result.current("  Build a dashboard  ", ["kb-1"]);
      resolveCreate({ ok: true, value: "chat-new-1" });
    });

    const [id1, id2] = await Promise.all([p1, p2]);
    expect(id1).toBe("chat-new-1");
    expect(id2).toBe("chat-new-1");
    expect(createChatDb).toHaveBeenCalledTimes(1);
    expect(createChatDb).toHaveBeenCalledWith("Build a dashboard");
    expect(setKnowledgebaseDb).toHaveBeenCalledWith("chat-new-1", "kb-1");
    expect(onChatCreated).toHaveBeenCalledWith("chat-new-1");
    expect(pushStateSpy).toHaveBeenCalledWith(
      null,
      "",
      ROUTES.CHATS.detail("chat-new-1"),
    );
    expect(
      useChatToolsStore.getState().toolsByChat["chat-new-1"],
    ).toEqual(["internal:tool:manage_artifact"]);
  });

  it("defaults title to New Chat when sent with prompt/attachment and handles creation errors", async () => {
    const createChatDb = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, value: "chat-prompt" })
      .mockRejectedValueOnce(new Error("Network failure"))
      .mockRejectedValueOnce("non-error");
    const setKnowledgebaseDb = vi.fn();
    const onChatCreated = vi.fn();

    const { result } = renderHook(() =>
      useLazyChatCreation({
        activeChatId: null,
        createChatDb,
        setKnowledgebaseDb,
        onChatCreated,
      }),
    );

    const id1 = await result.current("", [], "prompt-1", false);
    expect(id1).toBe("chat-prompt");
    expect(createChatDb).toHaveBeenCalledWith("New Chat");
    expect(setKnowledgebaseDb).not.toHaveBeenCalled();

    const id2 = await result.current("", [], undefined, true);
    expect(id2).toBeNull();
    expect(mockToastError).toHaveBeenCalledWith("Network failure");

    const id3 = await result.current("hi", []);
    expect(id3).toBeNull();
    expect(mockToastError).toHaveBeenCalledWith("Failed to start chat");
  });

  it("retains a newly created chat and retries only failed KB binding", async () => {
    const createChatDb = vi.fn().mockResolvedValue({ ok: true, value: "chat-created" });
    const setKnowledgebaseDb = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: { code: "FORBIDDEN", message: "KB inaccessible" } })
      .mockResolvedValueOnce({ ok: true, value: null });
    const onChatCreated = vi.fn();
    const { result } = renderHook(() => useLazyChatCreation({
      activeChatId: null, createChatDb, setKnowledgebaseDb, onChatCreated,
    }));
    await expect(result.current("draft", ["kb-first"])).resolves.toBeNull();
    expect(onChatCreated).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith("KB inaccessible");
    await expect(result.current("draft", ["kb-second"])).resolves.toBe("chat-created");
    expect(createChatDb).toHaveBeenCalledTimes(1);
    expect(setKnowledgebaseDb).toHaveBeenLastCalledWith("chat-created", "kb-second");
  });

});
