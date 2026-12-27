import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearInflightState,
  clearAllInflightState,
  restoreCachedStreamState,
  saveInflightState,
} from "@/hooks/chat/stream/use-stream-inflight-state";
import { clearHydrationState, getHydrationEpoch } from "@/lib/store/hydrated-resources";
import type { CachedStreamStateRefs } from "@/types/hooks/chat/stream/use-stream-types";

function createRestoreTarget() {
  const refs: CachedStreamStateRefs = {
    accumulatedTextRef: { current: "" },
    accumulatedReasoningRef: { current: "" },
    activeToolCallsRef: { current: [] },
    assistantMessageIdRef: { current: null },
  };
  return {
    refs,
    setters: {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    },
  };
}

describe("use-stream-inflight-state", () => {
  it("clears pending streams and only their storage entries", () => {
    sessionStorage.setItem("other", "keep");
    sessionStorage.setItem("chat_inflight_old", "old");
    saveInflightState("pending", { text: "pending", reasoning: "", toolCalls: [], assistantMessageId: null });
    clearAllInflightState();
    vi.advanceTimersByTime(300);
    expect(sessionStorage.getItem("other")).toBe("keep");
    expect(sessionStorage.getItem("chat_inflight_old")).toBeNull();
    expect(sessionStorage.getItem("chat_inflight_pending")).toBeNull();
  });

  it("tolerates storage access errors while clearing all state", () => {
    const spy = vi.spyOn(Storage.prototype, "key").mockImplementation(() => { throw new Error("unavailable"); });
    sessionStorage.setItem("chat_inflight_old", "old");
    expect(() => clearAllInflightState()).not.toThrow();
    spy.mockRestore();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
  });

  afterEach(() => {
    clearAllInflightState();
    vi.clearAllTimers();
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it("throttles sessionStorage writes to at most once per 250ms and coalesces rapid updates", () => {
    const chatId = "chat-throttle-1";
    saveInflightState(chatId, {
      text: "hello",
      reasoning: "thinking 1",
      toolCalls: [],
      assistantMessageId: "a1",
    });

    // Should not write synchronously
    expect(sessionStorage.getItem(`chat_inflight_${chatId}`)).toBeNull();

    // Another update before 250ms
    vi.advanceTimersByTime(100);
    saveInflightState(chatId, {
      text: "hello world",
      reasoning: "thinking 2",
      toolCalls: [],
      assistantMessageId: "a1",
    });

    expect(sessionStorage.getItem(`chat_inflight_${chatId}`)).toBeNull();

    // Advance remaining time
    vi.advanceTimersByTime(150);

    const stored = JSON.parse(
      sessionStorage.getItem(`chat_inflight_${chatId}`) || "{}",
    );
    expect(stored).toEqual({
      text: "hello world",
      reasoning: "thinking 2",
      toolCalls: [],
      assistantMessageId: "a1",
      epoch: getHydrationEpoch(),
    });
  });

  it("clearInflightState cancels pending timer and removes the item", () => {
    const chatId = "chat-throttle-2";
    saveInflightState(chatId, {
      text: "pending text",
      reasoning: "",
      toolCalls: [],
      assistantMessageId: null,
    });

    // Clear before timer fires
    clearInflightState(chatId);

    // Timer expires
    vi.advanceTimersByTime(300);

    expect(sessionStorage.getItem(`chat_inflight_${chatId}`)).toBeNull();
  });

  it("restores cached stream state into refs and setters", () => {
    const chatId = "chat-restore-1";
    sessionStorage.setItem(
      `chat_inflight_${chatId}`,
      JSON.stringify({
        text: "restored content",
        reasoning: "restored reasoning",
        toolCalls: [
          {
            toolCallId: "tc-1",
            toolName: "search",
            status: "calling",
          },
        ],
        assistantMessageId: "asst-123",
      }),
    );

    const refs = {
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [] as any[] },
      assistantMessageIdRef: { current: null as string | null },
    };

    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    restoreCachedStreamState(chatId, refs, setters);

    expect(refs.accumulatedTextRef.current).toBe("restored content");
    expect(setters.setStreamingContent).toHaveBeenCalledWith("restored content");
    expect(refs.accumulatedReasoningRef.current).toBe("restored reasoning");
    expect(setters.setStreamingReasoning).toHaveBeenCalledWith("restored reasoning");
    expect(refs.activeToolCallsRef.current).toHaveLength(1);
    expect(setters.setActiveToolCalls).toHaveBeenCalledWith(refs.activeToolCallsRef.current);
    expect(refs.assistantMessageIdRef.current).toBe("asst-123");
    expect(setters.setAssistantMessageId).toHaveBeenCalledWith("asst-123");
  });

  it("handles storage exceptions gracefully when saving and loading", () => {
    const chatId = "chat-error-1";
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceeded");
      });

    saveInflightState(chatId, {
      text: "error text",
      reasoning: "",
      toolCalls: [],
      assistantMessageId: null,
    });
    vi.advanceTimersByTime(250);

    setItemSpy.mockRestore();

    // Corrupted JSON in storage after clearing in-memory snapshot
    clearInflightState(chatId);
    sessionStorage.setItem(`chat_inflight_${chatId}`, "not-valid-json{{{");
    const refs = {
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [] as any[] },
      assistantMessageIdRef: { current: null },
    };
    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    expect(() =>
      restoreCachedStreamState(chatId, refs, setters),
    ).not.toThrow();
  });

  it("does not write to sessionStorage when the throttle timer fires with no pending payload", () => {
    const chatId = "chat-empty-flush";
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    // ponytail: white-box guard test — the only external way to reach the
    // "timer fired but payload already gone" branch is a payload-less save.
    saveInflightState(chatId, undefined as any);

    vi.advanceTimersByTime(250);

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(`chat_inflight_${chatId}`)).toBeNull();
    setItemSpy.mockRestore();
  });

  it("clearInflightState is safe to call when no timer or payload exists", () => {
    const chatId = "chat-clear-noop";

    expect(() => clearInflightState(chatId)).not.toThrow();
    expect(sessionStorage.getItem(`chat_inflight_${chatId}`)).toBeNull();
  });

  it("returns early when restoring a chat with nothing cached", () => {
    const refs = {
      accumulatedTextRef: { current: "keep" },
      accumulatedReasoningRef: { current: "keep" },
      activeToolCallsRef: { current: [{ toolCallId: "existing" }] as any[] },
      assistantMessageIdRef: { current: "keep-id" },
    };
    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    restoreCachedStreamState("chat-never-saved", refs, setters);

    expect(refs.accumulatedTextRef.current).toBe("keep");
    expect(refs.accumulatedReasoningRef.current).toBe("keep");
    expect(refs.activeToolCallsRef.current).toEqual([{ toolCallId: "existing" }]);
    expect(refs.assistantMessageIdRef.current).toBe("keep-id");
    expect(setters.setStreamingContent).not.toHaveBeenCalled();
    expect(setters.setStreamingReasoning).not.toHaveBeenCalled();
    expect(setters.setActiveToolCalls).not.toHaveBeenCalled();
    expect(setters.setAssistantMessageId).not.toHaveBeenCalled();
  });

  it("skips restoring individual fields that are empty or invalid", () => {
    const chatId = "chat-partial-restore";
    sessionStorage.setItem(
      `chat_inflight_${chatId}`,
      JSON.stringify({
        text: "",
        reasoning: "",
        toolCalls: [],
        assistantMessageId: null,
      }),
    );

    const refs = {
      accumulatedTextRef: { current: "keep-text" },
      accumulatedReasoningRef: { current: "keep-reasoning" },
      activeToolCallsRef: { current: [{ toolCallId: "keep-tool" }] as any[] },
      assistantMessageIdRef: { current: "keep-id" },
    };
    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    restoreCachedStreamState(chatId, refs, setters);

    expect(refs.accumulatedTextRef.current).toBe("keep-text");
    expect(refs.accumulatedReasoningRef.current).toBe("keep-reasoning");
    expect(refs.activeToolCallsRef.current).toEqual([{ toolCallId: "keep-tool" }]);
    expect(refs.assistantMessageIdRef.current).toBe("keep-id");
    expect(setters.setStreamingContent).not.toHaveBeenCalled();
    expect(setters.setStreamingReasoning).not.toHaveBeenCalled();
    expect(setters.setActiveToolCalls).not.toHaveBeenCalled();
    expect(setters.setAssistantMessageId).not.toHaveBeenCalled();
  });

  it("restores latest in-memory snapshot immediately even before 250ms throttle flush (C1-01)", () => {
    const chatId = "chat-memory-1";
    saveInflightState(chatId, {
      text: "QA mock first chunk. ",
      reasoning: "",
      toolCalls: [],
      assistantMessageId: "asst-1",
    });

    const refs = {
      accumulatedTextRef: { current: "Segment 5." },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [] as any[] },
      assistantMessageIdRef: { current: "asst-1" as string | null },
    };
    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    restoreCachedStreamState(chatId, refs, setters);
    expect(refs.accumulatedTextRef.current).toBe(
      "QA mock first chunk. Segment 5.",
    );
    expect(setters.setStreamingContent).toHaveBeenCalledWith(
      "QA mock first chunk. Segment 5.",
    );
  });

  it("skips restoring tool calls when the cached value is not an array", () => {
    const chatId = "chat-bad-toolcalls";
    sessionStorage.setItem(
      `chat_inflight_${chatId}`,
      JSON.stringify({
        text: "restored text",
        reasoning: "restored reasoning",
        toolCalls: "not-an-array",
        assistantMessageId: "asst-partial",
      }),
    );

    const refs = {
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [{ toolCallId: "keep-tool" }] as any[] },
      assistantMessageIdRef: { current: null as string | null },
    };
    const setters = {
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setActiveToolCalls: vi.fn(),
      setAssistantMessageId: vi.fn(),
    };

    restoreCachedStreamState(chatId, refs, setters);

    expect(refs.accumulatedTextRef.current).toBe("restored text");
    expect(setters.setStreamingContent).toHaveBeenCalledWith("restored text");
    expect(refs.accumulatedReasoningRef.current).toBe("restored reasoning");
    expect(setters.setStreamingReasoning).toHaveBeenCalledWith("restored reasoning");
    expect(refs.activeToolCallsRef.current).toEqual([{ toolCallId: "keep-tool" }]);
    expect(setters.setActiveToolCalls).not.toHaveBeenCalled();
    expect(refs.assistantMessageIdRef.current).toBe("asst-partial");
    expect(setters.setAssistantMessageId).toHaveBeenCalledWith("asst-partial");
  });

  it.each([
    ["the first", "the first reply", "the first reply"],
    ["first", "the first reply", "the first reply"],
    ["the first reply", "the first", "the first reply"],
    ["the first reply", "reply continues", "the first reply continues"],
  ])("merges cached text %j with live text %j", (cached, live, expected) => {
    const { refs, setters } = createRestoreTarget();
    refs.accumulatedTextRef.current = live;
    saveInflightState("chat-merge", {
      text: cached,
      reasoning: "",
      toolCalls: [],
      assistantMessageId: null,
    });

    restoreCachedStreamState("chat-merge", refs, setters);

    expect(refs.accumulatedTextRef.current).toBe(expected);
    expect(setters.setStreamingContent).toHaveBeenCalledWith(expected);
  });

  it.each(["memory", "sessionStorage"])("rejects a stale snapshot from %s", (source) => {
    const { refs, setters } = createRestoreTarget();
    const snapshot = { text: "stale", reasoning: "", toolCalls: [], assistantMessageId: null };
    if (source === "memory") {
      saveInflightState("chat-stale", snapshot);
    } else {
      sessionStorage.setItem(
        "chat_inflight_chat-stale",
        JSON.stringify({ ...snapshot, epoch: getHydrationEpoch() }),
      );
    }
    clearHydrationState();

    restoreCachedStreamState("chat-stale", refs, setters);

    expect(refs.accumulatedTextRef.current).toBe("");
    expect(setters.setStreamingContent).not.toHaveBeenCalled();
  });

  it("does not restore a snapshot for a different assistant message", () => {
    const { refs, setters } = createRestoreTarget();
    refs.assistantMessageIdRef.current = "current-assistant";
    saveInflightState("chat-mismatch", {
      text: "old reply",
      reasoning: "",
      toolCalls: [],
      assistantMessageId: "old-assistant",
    });

    restoreCachedStreamState("chat-mismatch", refs, setters);

    expect(refs.assistantMessageIdRef.current).toBe("current-assistant");
    expect(refs.accumulatedTextRef.current).toBe("");
    expect(setters.setStreamingContent).not.toHaveBeenCalled();
  });

  it("restores only missing tool calls and preserves live results", () => {
    const { refs, setters } = createRestoreTarget();
    const cachedCall = {
      toolCallId: "search",
      toolName: "search",
      args: { query: "weather" },
      status: "calling",
    } as const;
    const liveCall = { ...cachedCall, status: "complete", result: "sunny" } as const;
    const missingCall = {
      toolCallId: "lookup",
      toolName: "lookup",
      args: { city: "London" },
      status: "calling",
    } as const;
    refs.activeToolCallsRef.current = [liveCall];
    saveInflightState("chat-tools", {
      text: "",
      reasoning: "",
      toolCalls: [cachedCall, missingCall],
      assistantMessageId: null,
    });

    restoreCachedStreamState("chat-tools", refs, setters);
    restoreCachedStreamState("chat-tools", refs, setters);

    expect(refs.activeToolCallsRef.current).toEqual([missingCall, liveCall]);
    expect(setters.setActiveToolCalls).toHaveBeenCalledExactlyOnceWith([missingCall, liveCall]);
  });
});

