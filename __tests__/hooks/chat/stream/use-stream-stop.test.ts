import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeStopStream } from "@/hooks/chat/stream/use-stream-stop";
import { useAppStore } from "@/lib/store/use-app-store";

const mockPersistMessage = vi.hoisted(() => vi.fn());
vi.mock("@/actions/chats/persist-message", () => ({
  persistMessage: mockPersistMessage,
}));

const mockClearInflightState = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/chat/stream/use-stream-inflight-state", () => ({
  clearInflightState: mockClearInflightState,
}));

const mockLogError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => {
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: mockLogError,
    debug: vi.fn(),
  };
  return {
    getLogger: vi.fn(() => log),
    logger: log,
  };
});

describe("executeStopStream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPersistMessage.mockResolvedValue({ id: "asst-1" });
    global.fetch = vi.fn().mockResolvedValue({ ok: true });
    useAppStore.setState({
      chats: {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: {
            u1: { id: "u1", role: "user" },
          },
        },
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createRefs(overrides?: Partial<any>) {
    return {
      stoppedRef: { current: false },
      awaitingApprovalRef: { current: false },
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [] as any[] },
      assistantMessageIdRef: { current: null as string | null },
      pendingRef: { current: { userMessageId: "u1", model: "claude-3-5" } },
      rejoinedRef: { current: false },
      lastChunkTimeRef: { current: Date.now() },
      ...overrides,
    };
  }

  it("builds stopMetadata with reasoning and tool calls and awaits /api/chat/stop before persistMessage", async () => {
    const callOrder: string[] = [];
    global.fetch = vi.fn(async () => {
      callOrder.push("fetch-stop");
      return { ok: true } as Response;
    });
    mockPersistMessage.mockImplementation(async () => {
      callOrder.push("persist-message");
      return { id: "asst-msg-1" };
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial answer" },
      accumulatedReasoningRef: { current: "thought process" },
      activeToolCallsRef: {
        current: [
          {
            toolCallId: "tc-1",
            toolName: "calculator",
            args: { x: 1 },
            result: 2,
            status: "complete",
          },
          {
            toolCallId: "tc-2",
            toolName: "pending_tool",
            args: {},
            status: "calling",
          },
          {
            toolCallId: "tc-3",
            toolName: "delegate_task",
            args: { taskBrief: "echo" },
            result: {
              parts: [
                {
                  type: "tool-echo",
                  toolCallId: "nested-1",
                  state: "approval-requested",
                },
              ],
            },
            status: "calling",
          },
        ],
      },
      assistantMessageIdRef: { current: "asst-msg-1" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(refs.stoppedRef.current).toBe(true);
    expect(mockClearInflightState).toHaveBeenCalledWith("chat-1");
    expect(resetStreamingState).toHaveBeenCalled();
    expect(callOrder).toEqual(["fetch-stop", "persist-message"]);

    expect(addMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        id: "asst-msg-1",
        role: "assistant",
        content: "partial answer",
        parentId: "u1",
        reasoning: "thought process",
        metadata: expect.stringContaining('"stopped":true'),
      }),
    );

    const parsedMetadata = JSON.parse(addMessage.mock.calls[0][1].metadata);
    expect(parsedMetadata).toMatchObject({
      model: "claude-3-5",
      reasoning: "thought process",
      finishReason: "stop",
      stopped: true,
      pendingApprovals: [],
      toolCalls: [
        { toolCallId: "tc-1", toolName: "calculator", args: { x: 1 } },
        { toolCallId: "tc-2", toolName: "pending_tool", args: {} },
        { toolCallId: "tc-3", toolName: "delegate_task", args: { taskBrief: "echo" } },
      ],
      toolResults: [
        { toolCallId: "tc-1", toolName: "calculator", result: 2 },
        {
          toolCallId: "tc-2",
          toolName: "pending_tool",
          result: { error: "Tool execution was interrupted" },
        },
        {
          toolCallId: "tc-3",
          toolName: "delegate_task",
          result: {
            interrupted: true,
            error: "Tool execution was interrupted",
            parts: [
              {
                type: "tool-echo",
                toolCallId: "nested-1",
                state: "output-error",
                errorText: "Tool execution was interrupted",
              },
            ],
          },
        },
      ],
    });

    expect(mockPersistMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        id: "asst-msg-1",
        metadata: expect.stringContaining('"stopped":true'),
      }),
    );
  });

  it("skips destructive client overwrite when rejoinedRef is true", async () => {
    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      rejoinedRef: { current: true },
      accumulatedTextRef: { current: "rejoined partial text" },
      assistantMessageIdRef: { current: "rejoin-asst" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(global.fetch).toHaveBeenCalledWith("/api/chat/stop", expect.anything());
    expect(addMessage).toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("skips persistence when there is no text, reasoning, or tool calls", async () => {
    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: { current: [] },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(global.fetch).toHaveBeenCalledWith("/api/chat/stop", expect.anything());
    expect(addMessage).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("resolves user message id from assistant parentId when currentLeafId is an assistant message", async () => {
    useAppStore.setState({
      chats: {
        "chat-2": {
          id: "chat-2",
          currentLeafId: "a1",
          messages: {
            u0: { id: "u0", role: "user" },
            a1: { id: "a1", role: "assistant", parentId: "u0" },
          },
        },
      },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial answer" },
      pendingRef: { current: { userMessageId: null, model: "gpt-4o" } },
    });

    await executeStopStream("chat-2", addMessage, resetStreamingState, refs as any);

    expect(addMessage).toHaveBeenCalledWith(
      "chat-2",
      expect.objectContaining({ parentId: "u0" }),
    );
  });

  it("handles null leaf or unknown role gracefully when pending userMessageId is null", async () => {
    useAppStore.setState({
      chats: {
        "chat-3": {
          id: "chat-3",
          currentLeafId: "system-1",
          messages: {
            "system-1": { id: "system-1", role: "system" },
          },
        },
      },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial answer" },
      pendingRef: { current: { userMessageId: null, model: "gpt-4o" } },
    });

    await executeStopStream("chat-3", addMessage, resetStreamingState, refs as any);

    // Cannot resolve user message id, skips persistence
    expect(addMessage).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("preserves the snapshot and does not persist a stop when transport fails", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("network error"));

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to abort chat stream on server",
      { error: expect.any(Error) },
    );
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("preserves recoverable state when the stop endpoint returns 503", async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    const addMessage = vi.fn();
    await executeStopStream("chat-1", addMessage, vi.fn(), createRefs({
      accumulatedTextRef: { current: "partial" },
    }) as any);
    expect(mockClearInflightState).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
  });

  it("does not clear recoverable state when remote stop is only requested", async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    const addMessage = vi.fn();
    const reset = vi.fn();
    const refs = createRefs({ accumulatedTextRef: { current: "partial" } });
    await executeStopStream("chat-1", addMessage, reset, refs as any);
    expect(mockClearInflightState).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
    expect(addMessage).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(refs.stoppedRef.current).toBe(false);
  });

  it("ignores a late stop acknowledgement after the turn changes", async () => {
    const refs = createRefs({ accumulatedTextRef: { current: "partial" } });
    const addMessage = vi.fn();
    global.fetch = vi.fn(async () => {
      refs.pendingRef.current = { ...refs.pendingRef.current };
      return new Response(null, { status: 200 });
    });
    await executeStopStream("chat-1", addMessage, vi.fn(), refs as any);
    expect(addMessage).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("logs error when persistMessage returns ok: false", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true });
    mockPersistMessage.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Failed to persist" },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial message" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to persist stopped message",
      { code: "INTERNAL" },
    );
  });

  it("handles stop with only an in-flight tool call (status: calling) and preserves serverName", async () => {
    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "" },
      accumulatedReasoningRef: { current: "" },
      activeToolCallsRef: {
        current: [
          {
            toolCallId: "tc-calling-1",
            toolName: "mcp_weather",
            args: { city: "London" },
            status: "calling",
            serverName: "weather-server",
          },
        ],
      },
      assistantMessageIdRef: { current: "asst-tool-only" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);

    expect(addMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        id: "asst-tool-only",
        content: "",
        parentId: "u1",
      }),
    );

    const parsed = JSON.parse(addMessage.mock.calls[0][1].metadata);
    expect(parsed.toolCalls).toEqual([
      {
        toolCallId: "tc-calling-1",
        toolName: "mcp_weather",
        args: { city: "London" },
        serverName: "weather-server",
      },
    ]);
    expect(parsed.toolResults).toEqual([
      {
        toolCallId: "tc-calling-1",
        toolName: "mcp_weather",
        result: { error: "Tool execution was interrupted" },
        serverName: "weather-server",
      },
    ]);
  });

  it("resolves model from chat when stopping a rejoined stream with empty pendingRef model", async () => {
    useAppStore.setState({
      chats: {
        "chat-rejoined": {
          id: "chat-rejoined",
          currentLeafId: "u1",
          messages: {
            u0: {
              id: "u0",
              role: "assistant",
              metadata: JSON.stringify({ model: "anthropic/claude-3-7-sonnet" }),
            },
            u1: { id: "u1", role: "user" },
          },
        },
      },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      rejoinedRef: { current: true },
      pendingRef: { current: { userMessageId: "u1", model: "" } },
      accumulatedTextRef: { current: "rejoined response" },
      assistantMessageIdRef: { current: "asst-rejoined-1" },
    });

    await executeStopStream(
      "chat-rejoined",
      addMessage,
      resetStreamingState,
      refs as any,
    );

    const parsed = JSON.parse(addMessage.mock.calls[0][1].metadata);
    expect(parsed.model).toBe("anthropic/claude-3-7-sonnet");
  });

  it("falls back to userSettings defaultChatModelId when chat has no messages", async () => {
    useAppStore.setState({
      chats: {
        "chat-no-msgs": {
          id: "chat-no-msgs",
          currentLeafId: null,
        },
      },
      userSettings: {
        defaultChatModelId: "default-model-x",
      } as any,
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial" },
      pendingRef: { current: { userMessageId: "u1", model: "" } },
    });

    await executeStopStream(
      "chat-no-msgs",
      addMessage,
      resetStreamingState,
      refs as any,
    );

    const parsed = JSON.parse(addMessage.mock.calls[0][1].metadata);
    expect(parsed.model).toBe("default-model-x");
  });

  it("falls back to empty model string when no prior model and no user setting", async () => {
    useAppStore.setState({
      chats: {
        "chat-junk-meta": {
          id: "chat-junk-meta",
          currentLeafId: "u1",
          messages: {
            u0: {
              id: "u0",
              role: "assistant",
              metadata: JSON.stringify({ finishReason: "stop" }),
            },
            m1: {
              id: "m1",
              role: "user",
              metadata: JSON.stringify({ model: "should-be-ignored" }),
            },
            u1: { id: "u1", role: "user" },
          },
        },
      },
      userSettings: null,
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial" },
      pendingRef: { current: { userMessageId: "u1", model: "" } },
    });

    await executeStopStream(
      "chat-junk-meta",
      addMessage,
      resetStreamingState,
      refs as any,
    );

    const parsed = JSON.parse(addMessage.mock.calls[0][1].metadata);
    expect(parsed.model).toBe("");
  });

  it("resolves user message id from a user-role leaf when pending id is null", async () => {
    useAppStore.setState({
      chats: {
        "chat-leaf-user": {
          id: "chat-leaf-user",
          currentLeafId: "u9",
          messages: {
            u9: { id: "u9", role: "user" },
          },
        },
      },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial" },
      pendingRef: { current: { userMessageId: null, model: "gpt-4o" } },
    });

    await executeStopStream(
      "chat-leaf-user",
      addMessage,
      resetStreamingState,
      refs as any,
    );

    expect(addMessage).toHaveBeenCalledWith(
      "chat-leaf-user",
      expect.objectContaining({ parentId: "u9" }),
    );
  });

  it("skips persistence when the chat has no currentLeafId and pending id is null", async () => {
    useAppStore.setState({
      chats: {
        "chat-no-leaf": {
          id: "chat-no-leaf",
          messages: {
            u1: { id: "u1", role: "user" },
          },
        },
      },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial" },
      pendingRef: { current: { userMessageId: null, model: "gpt-4o" } },
    });

    await executeStopStream(
      "chat-no-leaf",
      addMessage,
      resetStreamingState,
      refs as any,
    );

    expect(addMessage).not.toHaveBeenCalled();
    expect(mockPersistMessage).not.toHaveBeenCalled();
  });

  it("handles persistMessage returning ok: true and ok: false result", async () => {
    mockPersistMessage.mockResolvedValueOnce({
      ok: true,
      value: { id: "msg-persisted-ok" },
    });

    const addMessage = vi.fn();
    const resetStreamingState = vi.fn();
    const refs = createRefs({
      accumulatedTextRef: { current: "partial text ok" },
      assistantMessageIdRef: { current: "asst-msg-ok" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);
    expect(mockLogError).not.toHaveBeenCalled();

    // A separate turn can stop again.
    refs.stoppedRef.current = false;
    // Now test persistMessage ok: false
    mockPersistMessage.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Failed to persist" },
    });

    await executeStopStream("chat-1", addMessage, resetStreamingState, refs as any);
    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to persist stopped message",
      { code: "INTERNAL" },
    );
  });
});

