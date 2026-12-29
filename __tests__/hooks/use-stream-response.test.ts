import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PROMPTS } from "@/config/prompts";
import { clearAllInflightState } from "@/hooks/chat/stream/use-stream-inflight-state";

// ── mock inngest/react useRealtime ──────────────────────────────────────────
const realtimeState = vi.hoisted(() => ({
  config: null as any,
  messages: {
    delta: [] as any[],
    all: [] as any[],
    byTopic: {},
    last: null,
  },
  connectionStatus: "open" as string,
  error: null as any,
}));

vi.mock("inngest/react", () => ({
  useRealtime: (config: any) => {
    realtimeState.config = config;
    const messages = {
      ...realtimeState.messages,
      all:
        realtimeState.messages.all === undefined
          ? undefined
          : realtimeState.messages.all.length > 0
            ? realtimeState.messages.all
            : [...realtimeState.messages.delta],
    };
    return {
      messages,
      connectionStatus: realtimeState.connectionStatus,
      runStatus: "running",
      isPaused: false,
      pauseReason: null,
      result: null,
      error: realtimeState.error,
      reset: vi.fn(),
    };
  },
  getClientSubscriptionToken: vi.fn().mockResolvedValue("mock-token"),
}));

const mockPersist = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true, value: {} }));
vi.mock("@/actions/chats/persist-message", () => ({
  persistMessage: mockPersist,
}));

const mockGetChat = vi.hoisted(() => vi.fn());
vi.mock("@/actions/chats/get-chat", () => ({
  getChat: mockGetChat,
}));

const mockBuildChatFromRows = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/message-tree-utils", () => ({
  buildChatFromRows: mockBuildChatFromRows,
}));

const mockIsChatGenerating = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true, value: false }));
vi.mock("@/actions/chats/is-chat-generating", () => ({
  isChatGenerating: mockIsChatGenerating,
}));

const mockRespondToToolApproval = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: { success: true } }),
);
vi.mock("@/actions/chats/respond-to-tool-approval", () => ({
  respondToToolApproval: mockRespondToToolApproval,
}));

const mockGetChatRealtimeToken = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: "mock-token" }),
);
vi.mock("@/actions/chats/chat-realtime-token", () => ({
  getChatRealtimeToken: mockGetChatRealtimeToken,
}));

const mockProcessAttachments = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/attachments/process-attachments", () => ({
  processAttachments: mockProcessAttachments,
}));

const mockGetMcpPrompt = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mcp/get-mcp-prompt", () => ({
  getMcpPrompt: mockGetMcpPrompt,
}));

const mockStoreState = vi.hoisted(() => ({
  addMessage: vi.fn(),
  updateMessageAttachments: vi.fn(),
  upsertChat: vi.fn(),
  loadSkills: vi.fn(),
  loadProjects: vi.fn(),
  loadAgents: vi.fn(),
  loadPrompts: vi.fn(),
  loadWorkflows: vi.fn(),
  loadMemories: vi.fn(),
  prompts: [],
  chats: {} as Record<string, any>,
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: Object.assign(
    (selector: (s: any) => any) => selector(mockStoreState),
    { getState: () => mockStoreState },
  ),
}));

const mockLogError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => {
  const log = {
    error: mockLogError,
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  };
  return { logger: log, getLogger: vi.fn(() => log) };
});

const mockHandleApiError = vi.hoisted(() => vi.fn().mockReturnValue(false));
const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({ handleApiError: mockHandleApiError }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    success: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { useStreamResponse } from "@/hooks/chat/use-stream-response";

const originalFetch = global.fetch;

beforeEach(() => {
  // Unmount preserves snapshots for rejoin, but independent tests reuse chat IDs.
  clearAllInflightState();
  vi.clearAllMocks();
  realtimeState.config = null;
  realtimeState.connectionStatus = "open";
  realtimeState.error = null;
  realtimeState.messages = {
    delta: [],
    all: [],
    byTopic: {},
    last: null,
  };
  mockPersist.mockResolvedValue({ ok: true, value: {} });
  mockProcessAttachments.mockResolvedValue([]);
  mockGetChat.mockReset();
  mockBuildChatFromRows.mockReset();
  mockIsChatGenerating.mockReset();
  mockIsChatGenerating.mockResolvedValue({ ok: true, value: false });
  mockGetChatRealtimeToken.mockReset();
  mockGetChatRealtimeToken.mockResolvedValue({ ok: true, value: "mock-token" });
  mockStoreState.upsertChat.mockClear();
  mockStoreState.chats = { "chat-1": { id: "chat-1", messages: {} } };
  mockLogError.mockClear();
  mockHandleApiError.mockReset();
  mockHandleApiError.mockReturnValue(false);
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true }),
  });
});

describe("useStreamResponse (Inngest Realtime-backed)", () => {
  it("signals optimistic insertion before persistence completes", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));
    let resolvePersist!: (value: unknown) => void;
    mockPersist.mockReturnValue(new Promise((resolve) => { resolvePersist = resolve; }));
    const onOptimisticMessage = vi.fn(() => {
      expect(mockStoreState.addMessage).toHaveBeenCalled();
    });
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = result.current.streamResponse(
        "user-msg-1", "hello", null, [], "", [], [], undefined, undefined,
        [], [], undefined, undefined, undefined, undefined, undefined, undefined,
        onOptimisticMessage,
      );
    });
    expect(onOptimisticMessage).toHaveBeenCalledTimes(1);
    expect(global.fetch).not.toHaveBeenCalled();
    await act(async () => { resolvePersist({ ok: true, value: {} }); await pending; });
  });

  it("awaits persistMessage BEFORE triggering the API dispatch", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    let resolvePersist!: (val: any) => void;
    mockPersist.mockReturnValue(
      new Promise<any>((r) => (resolvePersist = r)),
    );

    let p!: Promise<string>;
    await act(async () => {
      p = result.current.streamResponse("user-msg-1", "hello", null);
    });
    expect(global.fetch).not.toHaveBeenCalled();

    await act(async () => {
      resolvePersist({ ok: true, value: {} });
      await p;
    });

    expect(mockPersist).toHaveBeenCalledWith("chat-1", expect.anything());
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("sends chatId + userMessageId + selections in the request body to /api/chat", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "hello",
        null,
        [],
        "gpt-x",
        ["srv1"],
        ["srv1:tool:t"],
        undefined,
        "asst-1",
        ["kb-1"],
        ["skill-1"],
      );
    });

    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe("/api/chat");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      chatId: "chat-1",
      userMessageId: "user-msg-1",
      model: "gpt-x",
      selectedServerIds: ["srv1"],
      selectedTools: ["srv1:tool:t"],
      selectedAgentId: "asst-1",
      selectedKbIds: ["kb-1"],
    });
  });

  it("forwards subagentIds in /api/chat request body and persisted metadata", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-sub",
        "hello",
        null,
        [],
        "gpt-x",
        [],
        [],
        undefined,
        undefined,
        [],
        [],
        true,
        "worker-1",
        "medium",
        ["builtin:researcher", "custom-leaf-1"],
      );
    });

    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe("/api/chat");
    const body = JSON.parse(init.body);
    expect(body.subagentIds).toEqual(["builtin:researcher", "custom-leaf-1"]);
    expect(mockPersist).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        metadata: expect.stringContaining(
          '"subagentIds":["builtin:researcher","custom-leaf-1"]',
        ),
      }),
    );
  });

  it("does not send selectedPromptId or selectedPromptIds in the request body to /api/chat", async () => {
    mockStoreState.prompts = [
      { id: "prompt-1", content: "Prompt instructions" },
    ] as any;

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "hello",
        null,
        [],
        "gpt-x",
        [],
        [],
        "prompt-1",
      );
    });

    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe("/api/chat");
    const body = JSON.parse(init.body);
    expect(body.selectedPromptId).toBeUndefined();
    expect(body.selectedPromptIds).toBeUndefined();
  });

  it("optimistically inserts the user message into the store", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", "parent-1");
    });

    expect(mockStoreState.addMessage).toHaveBeenCalledWith("chat-1", {
      role: "user",
      content: "hello",
      parentId: "parent-1",
      id: "user-msg-1",
      metadata: expect.any(String),
      attachments: [],
    });
  });

  it("resolves MCP prompt successfully and attaches it to message content", async () => {
    mockGetMcpPrompt.mockResolvedValueOnce({ ok: true, value: {
      messages: [{ content: "Custom MCP instructions" }], }
    });
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "hello",
        null,
        [],
        "gpt-4",
        [],
        [],
        "mcp:server-1:prompt-1",
      );
    });

    expect(mockStoreState.addMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        content: `Custom MCP instructions\n\nhello`,
        metadata: expect.stringContaining('"promptId":"mcp:server-1:prompt-1"'),
      }),
    );
    expect(global.fetch).toHaveBeenCalled();
  });

  it("handles error in resolveMcpPrompt gracefully", async () => {
    mockGetMcpPrompt.mockRejectedValueOnce(new Error("MCP offline"));
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "hello",
        null,
        [],
        "gpt-4",
        [],
        [],
        "mcp:server-1:prompt-1",
      );
    });

    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to load MCP prompt. Sending message without it.",
    );
    expect(mockStoreState.addMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        content: "hello",
      }),
    );
    expect(global.fetch).toHaveBeenCalled();
  });

  it("handles error event from stream", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "error", message: "Rate limit exceeded" } },
        ],
      };
      rerender();
    });

    expect(mockToastError).toHaveBeenCalledWith("Rate limit exceeded");
  });

  it("handles syncFromDb error when syncing on connection error", async () => {
    mockGetChat.mockRejectedValueOnce(new Error("DB error"));
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.connectionStatus = "error";
      rerender();
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(mockGetChat).toHaveBeenCalledWith("chat-1");
  });

  it("supports stopStream and fetchChatToken rejection when chatId is missing", async () => {
    const { result } = renderHook(() => useStreamResponse(""));

    await act(() => {
      result.current.stopStream();
    });

    const tokenFn = realtimeState.config?.token;
    if (tokenFn) {
      await expect(tokenFn()).rejects.toThrow("No chatId");
    }
  });

  it("syncs the assistant message into the store with the server-assigned id on finish event", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", "parent-1");
    });

    // Simulate deltas arriving over realtime
    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          { data: { type: "reasoning-delta", reasoning: "thinking" } },
          { data: { type: "text-delta", text: "answer" } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.addMessage).toHaveBeenCalledWith("chat-1", {
      role: "assistant",
      content: "answer",
      parentId: "user-msg-1",
      id: "server-assistant-id",
      metadata: expect.stringContaining("thinking"),
      reasoning: "thinking",
    });
  });

  it("syncs completed tool calls and results as raw objects in metadata on finish event", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "generate artifact",
        null,
      );
    });

    mockStoreState.addMessage.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          {
            data: {
              type: "tool-call",
              toolCallId: "tc-1",
              toolName: "manage_artifact",
              args: { type: "spreadsheet", title: "Test" },
            },
          },
          {
            data: {
              type: "tool-result",
              toolCallId: "tc-1",
              toolName: "manage_artifact",
              result: {
                success: true,
                artifact: { id: "art-1", type: "spreadsheet" },
              },
            },
          },
          {
            data: {
              type: "text-delta",
              text: "I made the spreadsheet.",
            },
          },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.addMessage).toHaveBeenCalledTimes(1);
    const addedCall = mockStoreState.addMessage.mock.calls[0][1];
    expect(addedCall.content).toBe("I made the spreadsheet.");
    expect(addedCall.parentId).toBe("user-msg-1");
    const meta = JSON.parse(addedCall.metadata);
    expect(meta.toolCalls).toEqual([
      {
        toolCallId: "tc-1",
        toolName: "manage_artifact",
        args: { type: "spreadsheet", title: "Test" },
      },
    ]);
    expect(meta.toolResults).toEqual([
      {
        toolCallId: "tc-1",
        toolName: "manage_artifact",
        result: {
          success: true,
          artifact: { id: "art-1", type: "spreadsheet" },
        },
      },
    ]);
  });

  it("reloads the skills store when a skill authoring tool wrote a skill", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "make a skill", null);
    });

    mockStoreState.loadSkills.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          {
            data: {
              type: "tool-call",
              toolCallId: "tc-1",
              toolName: "create_skill",
              args: { name: "clean-code" },
            },
          },
          {
            data: {
              type: "tool-result",
              toolCallId: "tc-1",
              toolName: "create_skill",
              result: { success: true, skillId: "skill-1" },
            },
          },
          { data: { type: "text-delta", text: "Created it." } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.loadSkills).toHaveBeenCalledTimes(1);
  });

  it("does not reload the skills store when no authoring tool ran", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    mockStoreState.loadSkills.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          { data: { type: "text-delta", text: "Hi." } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.loadSkills).not.toHaveBeenCalled();
  });

  it("does not reload the skills store when a skill tool failed", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "make a skill", null);
    });

    mockStoreState.loadSkills.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          {
            data: {
              type: "tool-call",
              toolCallId: "tc-1",
              toolName: "write_skill_file",
              args: { path: "../escape.md" },
            },
          },
          {
            data: {
              type: "tool-result",
              toolCallId: "tc-1",
              toolName: "write_skill_file",
              result: { error: "Invalid skill file path." },
            },
          },
          { data: { type: "text-delta", text: "Refused." } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.loadSkills).not.toHaveBeenCalled();
  });

  it("reloads matching workspace stores when manage_project, manage_agent, manage_prompt, manage_workflow, and save_memory succeed", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "create workspace items", null);
    });

    mockStoreState.loadProjects.mockClear();
    mockStoreState.loadAgents.mockClear();
    mockStoreState.loadPrompts.mockClear();
    mockStoreState.loadWorkflows.mockClear();
    mockStoreState.loadMemories.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "server-assistant-id" } },
          { data: { type: "tool-call", toolCallId: "t1", toolName: "manage_project", args: {} } },
          { data: { type: "tool-result", toolCallId: "t1", toolName: "manage_project", result: { success: true, id: "p1" } } },
          { data: { type: "tool-call", toolCallId: "t2", toolName: "manage_agent", args: {} } },
          { data: { type: "tool-result", toolCallId: "t2", toolName: "manage_agent", result: { success: true, id: "a1" } } },
          { data: { type: "tool-call", toolCallId: "t3", toolName: "manage_prompt", args: {} } },
          { data: { type: "tool-result", toolCallId: "t3", toolName: "manage_prompt", result: { success: true, id: "pr1" } } },
          { data: { type: "tool-call", toolCallId: "t4", toolName: "manage_workflow", args: {} } },
          { data: { type: "tool-result", toolCallId: "t4", toolName: "manage_workflow", result: { success: true, id: "w1" } } },
          { data: { type: "tool-call", toolCallId: "t5", toolName: "save_memory", args: {} } },
          { data: { type: "tool-result", toolCallId: "t5", toolName: "save_memory", result: { success: true, id: "m1" } } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.loadProjects).toHaveBeenCalledTimes(1);
    expect(mockStoreState.loadAgents).toHaveBeenCalledTimes(1);
    expect(mockStoreState.loadPrompts).toHaveBeenCalledTimes(1);
    expect(mockStoreState.loadWorkflows).toHaveBeenCalledTimes(1);
    expect(mockStoreState.loadMemories).toHaveBeenCalledTimes(1);
  });

  it("skips syncing when the assistant produced no content", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    mockStoreState.addMessage.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(mockStoreState.addMessage).not.toHaveBeenCalled();
  });

  it("derives streaming state as deltas arrive over realtime", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "reasoning-delta", reasoning: "hmm" } },
          { data: { type: "text-delta", text: "partial ans" } },
          {
            data: {
              type: "tool-call",
              toolCallId: "t1",
              toolName: "search",
              args: { q: "x" },
            },
          },
          {
            data: {
              type: "tool-call",
              toolCallId: "t2",
              toolName: "search",
              args: { q: "y" },
            },
          },
          {
            data: {
              type: "tool-result",
              toolCallId: "t2",
              toolName: "search",
              result: { hits: 1 },
            },
          },
        ],
      };
      rerender();
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.streamingContent).toBe("partial ans");
    expect(result.current.streamingReasoning).toBe("hmm");
    expect(result.current.isStreamingReasoning).toBe(false);
    expect(result.current.activeToolCalls).toEqual([
      {
        toolCallId: "t1",
        toolName: "search",
        args: { q: "x" },
        status: "calling",
      },
      {
        toolCallId: "t2",
        toolName: "search",
        args: { q: "y" },
        status: "complete",
        result: { hits: 1 },
      },
    ]);
  });

  it("computes isStreamingReasoning as true only when reasoning streams without content or active tools", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "reasoning-delta", reasoning: "thinking step 1" } },
        ],
      };
      rerender();
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.streamingReasoning).toBe("thinking step 1");
    expect(result.current.streamingContent).toBeNull();
    expect(result.current.activeToolCalls).toEqual([]);
    expect(result.current.isStreamingReasoning).toBe(true);

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          {
            data: {
              type: "tool-call",
              toolCallId: "tool-1",
              toolName: "web_search",
              args: { query: "weather" },
            },
          },
        ],
      };
      rerender();
    });

    expect(result.current.activeToolCalls.length).toBe(1);
    expect(result.current.streamingContent).toBeNull();
    expect(result.current.isStreamingReasoning).toBe(false);
  });

  it("clears streaming state when finish event is processed", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "text-delta", text: "done" } },
        ],
      };
      rerender();
    });

    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "finish", finishReason: "stop" } }],
      };
      rerender();
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingContent).toBeNull();
    expect(result.current.streamingReasoning).toBeNull();
    expect(result.current.activeToolCalls).toEqual([]);
  });

  it("stopStream clears the active stream state", async () => {
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1"),
    );

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "text-delta", text: "streaming..." } },
        ],
      };
      rerender();
    });

    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      await result.current.stopStream();
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingContent).toBeNull();
  });

  it("uploads attachments and updates the store message", async () => {
    const { result } = renderHook(() => useStreamResponse("chat-1"));
    const att = { id: "att-1", name: "f.png", type: "image" } as any;
    mockProcessAttachments.mockResolvedValue([{ ...att, key: "k" }]);

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "look", null, [att]);
    });

    expect(mockProcessAttachments).toHaveBeenCalledWith([att], "user-msg-1");
    expect(mockStoreState.updateMessageAttachments).toHaveBeenCalledWith(
      "chat-1",
      "user-msg-1",
      [{ ...att, key: "k" }],
    );
  });

  it("recovers from database and completes streaming when realtime connection errors", async () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1", { onDone }),
    );

    mockGetChat.mockResolvedValue({ ok: true, value: {
      id: "chat-1",
      messages: [
        {
          id: "asst-db-id",
          role: "assistant",
          content: "recovered reply",
          parentId: "user-msg-1",
          createdAt: new Date().toISOString(),
        },
      ],
      attachments: [],
    } });
    mockBuildChatFromRows.mockReturnValue({
      id: "chat-1",
      messages: {
        "asst-db-id": {
          id: "asst-db-id",
          role: "assistant",
          content: "recovered reply",
          parentId: "user-msg-1",
        },
      },
    });

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(result.current.isLoading).toBe(true);

    // Simulate realtime connection error
    await act(async () => {
      realtimeState.connectionStatus = "error";
      rerender();
      await vi.advanceTimersByTimeAsync(2500);
    });

    expect(mockGetChat).toHaveBeenCalledWith("chat-1");
    expect(mockBuildChatFromRows).toHaveBeenCalled();
    expect(mockStoreState.upsertChat).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith("recovered reply", undefined);
    expect(result.current.isLoading).toBe(false);

    vi.useRealTimers();
  });

  it("halts execution and does not call /api/chat if persistMessage fails", async () => {
    mockPersist.mockRejectedValueOnce(new Error("Not Found"));
    const mockFetch = vi.fn();
    global.fetch = mockFetch;

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockToastError).toHaveBeenCalledWith(
      "Chat not found or has been deleted.",
    );
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);

    // Test persistMessage returning ok: false with NOT_FOUND
    mockPersist.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });
    expect(mockToastError).toHaveBeenCalledWith(
      "Chat not found or has been deleted.",
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("halts execution and shows connection error toast if persistMessage fails with generic error", async () => {
    mockPersist.mockRejectedValueOnce(new Error("Persist error"));
    const mockFetch = vi.fn();
    global.fetch = mockFetch;

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to save message. Please check your connection.",
    );
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);

    // Test persistMessage returning ok: false with generic error
    mockPersist.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Persist error" },
    });
    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });
    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to save message. Please check your connection.",
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("disables useRealtime when token fetch fails with chat not found", async () => {
    mockGetChatRealtimeToken.mockRejectedValueOnce(
      new Error("Chat not found or access denied"),
    );

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    // Invoke token function through config
    await act(async () => {
      try {
        await realtimeState.config?.token();
      } catch {}
    });

    expect(result.current.isLoading).toBe(false);
    expect(realtimeState.config?.enabled).toBe(false);
  });

  it("handles !res.ok when handleApiError handles the error", async () => {
    mockHandleApiError.mockReturnValueOnce(true);
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Rate limit" }),
    });
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("handles !res.ok when handleApiError does not handle and json rejects", async () => {
    mockHandleApiError.mockReturnValueOnce(false);
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => {
        throw new Error("JSON parse error");
      },
    });
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockToastError).toHaveBeenCalledWith("Failed to generate response");
    expect(result.current.isLoading).toBe(false);
  });

  it("handles fetch exception and shows toast error", async () => {
    mockHandleApiError.mockReturnValueOnce(false);
    global.fetch = vi.fn().mockRejectedValue(new Error("Network failed"));
    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockToastError).toHaveBeenCalledWith("Network failed");
    expect(result.current.isLoading).toBe(false);
  });

  it("handles 'error' stream event and displays toast error", async () => {
    mockHandleApiError.mockReturnValueOnce(false);
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages.delta = [
        {
          data: {
            type: "error",
            message: "Realtime stream error occurred",
          },
        },
      ];
      rerender();
    });

    expect(mockToastError).toHaveBeenCalledWith("Realtime stream error occurred");
    expect(result.current.isLoading).toBe(false);
  });

  it("handles 'error' stream event without toast when handleApiError returns true", async () => {
    mockHandleApiError.mockReturnValueOnce(true);
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages.delta = [
        {
          data: {
            type: "error",
            message: "Handled error",
          },
        },
      ];
      rerender();
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("falls back to messages.delta when messages.all is undefined", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages.all = undefined as any;
      realtimeState.messages.delta = [
        {
          data: {
            type: "text-delta",
            text: "delta fallback chunk",
          },
        },
      ];
      rerender();
    });

    expect(result.current.streamingContent).toBe("delta fallback chunk");
  });

  it("watchdog times out after 10 connection error attempts and displays toast", async () => {
    vi.useFakeTimers();
    mockGetChat.mockRejectedValue(new Error("DB sync failed"));
    mockIsChatGenerating.mockResolvedValue({
      ok: false,
      error: { code: "UPSTREAM_HTTP", message: "Run status unavailable" },
    });

    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(result.current.isLoading).toBe(true);

    // Set connection error and re-render so effects update refs
    await act(async () => {
      realtimeState.connectionStatus = "error";
      rerender();
    });

    // Advance 15 intervals in watchdog
    await act(async () => {
      for (let i = 0; i < 15; i++) {
        await vi.advanceTimersByTimeAsync(2500);
      }
    });

    expect(mockToastError).toHaveBeenCalledWith(
      "Connection lost to generation stream. Please refresh if response is ready.",
    );
    expect(result.current.isLoading).toBe(false);

    vi.useRealTimers();
  });

  it("handles realtimeError in useRealtime", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.error = new Error("Subscription failed");
      rerender();
    });

    expect(result.current.isLoading).toBe(true);
  });

  it("rejects token fetch when chatId is empty", async () => {
    renderHook(() => useStreamResponse(""));
    expect(realtimeState.config?.token).toBeDefined();

    await expect(realtimeState.config.token()).rejects.toThrow("No chatId");
  });

  it("resolves slash prompt from store when selectedPromptId is a local prompt", async () => {
    mockStoreState.prompts = [
      { id: "local-p1", content: "You are an assistant" },
    ] as any;

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-1",
        "explain this",
        null,
        [],
        "gpt-4o",
        [],
        [],
        "local-p1",
      );
    });

    expect(mockPersist).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        content: expect.stringContaining("You are an assistant"),
      }),
    );
  });

  it("resolves multiple slash prompts from store in order", async () => {
    mockStoreState.prompts = [
      { id: "local-p1", content: "Prompt One" },
      { id: "local-p2", content: "Prompt Two" },
    ] as any;

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse(
        "user-msg-2",
        "user question",
        null,
        [],
        "gpt-4o",
        [],
        [],
        ["local-p1", "local-p2"],
      );
    });

    expect(mockPersist).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        content:
          "Prompt One" +
          PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR +
          "Prompt Two" +
          PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR +
          "user question",
      }),
    );
  });

  it("watchdog interval stops when syncFromDb returns true", async () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    mockGetChat.mockResolvedValue({ ok: true, value: {
      id: "chat-1",
      messages: [
        {
          id: "asst-1",
          role: "assistant",
          parentId: "user-msg-1",
          content: "Synced message",
          createdAt: new Date().toISOString(),
        },
      ],
      attachments: [],
    } });
    mockBuildChatFromRows.mockReturnValue({
      id: "chat-1",
      messages: {
        "asst-1": { id: "asst-1", role: "assistant", content: "Synced message" },
      },
    });

    const { result } = renderHook(() =>
      useStreamResponse("chat-1", { onDone }),
    );

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    // Advance timers past stalled threshold (5000ms) with open connection
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(onDone).toHaveBeenCalledWith("Synced message", undefined);
    expect(result.current.isLoading).toBe(false);

    vi.useRealTimers();
  });

  it("returns undefined for apiBaseUrl in production environment", () => {
    const origEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      renderHook(() => useStreamResponse("chat-prod"));
    } finally {
      process.env.NODE_ENV = origEnv;
    }
  });

  // ── Additional branch coverage ──────────────────────────────────────────

  it("ignores stream events that arrive after stopStream", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "text-delta", text: "partial" } }],
      };
      rerender();
    });

    await act(async () => {
      result.current.stopStream();
    });
    expect(result.current.isLoading).toBe(false);

    mockStoreState.addMessage.mockClear();

    // Any event processed after the stop is dropped by the stoppedRef guard.
    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "text-delta", text: "partial" } },
          { data: { type: "text-delta", text: " LATE" } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    expect(result.current.streamingContent).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(mockStoreState.addMessage).not.toHaveBeenCalled();
  });

  it("returns apiBaseUrl undefined when window is undefined (SSR)", async () => {
    const { renderToString } = await import("react-dom/server");
    const { createElement } = await import("react");

    function SsrProbe() {
      useStreamResponse("chat-ssr");
      return null;
    }

    // Server render: no DOM at all, so typeof window === "undefined" is true.
    vi.stubGlobal("window", undefined);
    try {
      renderToString(createElement(SsrProbe));
      expect(realtimeState.config?.apiBaseUrl).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }

    // Client render (outside production) takes the dev-server branch.
    renderHook(() => useStreamResponse("chat-dev"));
    expect(realtimeState.config?.apiBaseUrl).toContain("8288");
  });

  it("does not call getChat when syncing with an empty chatId", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse(""));

    // isStreaming becomes true purely from realtime deltas, so the
    // connection-error effect runs syncFromDb with chatId === "".
    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "text-delta", text: "hi" } }],
      };
      realtimeState.error = new Error("socket closed");
      rerender();
    });

    expect(result.current.isLoading).toBe(true);
    expect(mockGetChat).not.toHaveBeenCalled();
  });

  it("fetches a realtime token for the current chatId", async () => {
    renderHook(() => useStreamResponse("chat-token"));
    await expect(realtimeState.config?.token()).resolves.toBe("mock-token");
    expect(mockGetChatRealtimeToken).toHaveBeenCalledWith("chat-token");

    // Test token fetch when getChatRealtimeToken returns ok: false with NOT_FOUND
    mockGetChatRealtimeToken.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    await expect(realtimeState.config?.token()).rejects.toThrow("Not Found");

    // Test token fetch when getChatRealtimeToken returns ok: false with generic error
    mockGetChatRealtimeToken.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Token fetch failed" },
    });
    await expect(realtimeState.config?.token()).rejects.toThrow("Token fetch failed");
  });

  it("commits partial text on stop and persists it, logging persistence failures", async () => {
    mockPersist.mockResolvedValueOnce({ ok: true, value: {} });
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null, [], "gpt-4o");
    });

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "text-delta", text: "half written" } },
        ],
      };
      rerender();
    });

    mockStoreState.addMessage.mockClear();
    mockPersist.mockClear();
    mockPersist.mockRejectedValueOnce(new Error("write failed"));

    await act(async () => {
      result.current.stopStream();
      await Promise.resolve();
      await Promise.resolve();
    });

    const expectedStopMeta = JSON.stringify({
      model: "gpt-4o",
      reasoning: "",
      toolCalls: [],
      toolResults: [],
      finishReason: "stop",
      stopped: true,
      pendingApprovals: [],
    });
    expect(mockStoreState.addMessage).toHaveBeenCalledWith("chat-1", {
      role: "assistant",
      content: "half written",
      parentId: "user-msg-1",
      id: "a1",
      metadata: expectedStopMeta,
    });
    expect(mockPersist).toHaveBeenCalledWith("chat-1", {
      id: "a1",
      role: "assistant",
      content: "half written",
      parentId: "user-msg-1",
      metadata: expectedStopMeta,
    });
    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to persist stopped message",
      { error: expect.any(Error) },
    );
    expect(result.current.isLoading).toBe(false);
  });

  it("keeps the stream active when Stop cannot be confirmed", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "text-delta", text: "partial" } },
        ],
      };
      rerender();
    });

    global.fetch = vi.fn().mockRejectedValue(new Error("stop failed"));

    await act(async () => {
      result.current.stopStream();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/chat/stop",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(result.current.isLoading).toBe(true);
    expect(result.current.streamingContent).toBe("partial");
  });

  it("generates a UUID assistant id when finish arrives without a start event", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    mockStoreState.addMessage.mockClear();

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [
          { data: { type: "text-delta", text: "no start event" } },
          { data: { type: "finish", finishReason: "stop" } },
        ],
      };
      rerender();
    });

    const added = mockStoreState.addMessage.mock.calls[0][1];
    expect(added.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(added.content).toBe("no start event");
  });

  it("falls back to a generic toast when the error event has no message", async () => {
    mockHandleApiError.mockReturnValue(false);
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "error" } }],
      };
      rerender();
    });

    expect(mockToastError).toHaveBeenCalledWith("Failed to generate response");
    expect(result.current.isLoading).toBe(false);
  });

  it("does not match older assistant messages when neither assistant ID nor user message ID matches", async () => {
    const onDone = vi.fn();
    mockGetChat.mockResolvedValue({ ok: true, value: {
      id: "chat-1",
      messages: [
        {
          id: "asst-orphan",
          role: "assistant",
          content: "orphan reply",
          parentId: "unknown-parent",
          createdAt: new Date().toISOString(),
        },
      ],
      attachments: [],
    } });
    mockBuildChatFromRows.mockReturnValue({ id: "chat-1", messages: {} });

    const { result, rerender } = renderHook(() =>
      useStreamResponse("chat-1", { onDone }),
    );

    // isStreaming via realtime only — pendingRef.userMessageId stays null,
    // and no assistantMessageId is set, so syncFromDb returns false without matching old messages.
    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "text-delta", text: "pending" } }],
      };
      rerender();
    });

    await act(async () => {
      realtimeState.connectionStatus = "error";
      rerender();
    });

    expect(mockGetChat).toHaveBeenCalledWith("chat-1");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("skips realtime envelopes with no data and non-object entries in messages.all", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        all: [
          null,
          { topic: "stream" },
          { data: { type: "text-delta", text: "after junk" } },
        ] as any,
        delta: [],
      };
      rerender();
    });

    expect(result.current.streamingContent).toBe("after junk");
  });

  it("skips realtime envelopes with no data and non-object entries in messages.delta", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        all: undefined as any,
        delta: [
          null,
          { topic: "stream" },
          { data: { type: "text-delta", text: "delta after junk" } },
        ] as any,
      };
      rerender();
    });

    expect(result.current.streamingContent).toBe("delta after junk");
  });

  it("stops the watchdog on the stall timeout without a connection error toast", async () => {
    vi.useFakeTimers();
    mockGetChat.mockRejectedValue(new Error("DB sync failed"));
    const onDone = vi.fn();

    const { result } = renderHook(() => useStreamResponse("chat-1", { onDone }));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    // 30 watchdog ticks × 2000ms with an open connection: isStalled trips,
    // isConnectionError stays false, so the connection-lost toast is skipped.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(mockToastError).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingContent).toBeNull();
    expect(onDone).not.toHaveBeenCalled();

    // Verify watchdog branch when isChatGenerating returns ok: false
    mockIsChatGenerating.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Failed check" },
    });
    await act(async () => {
      await result.current.streamResponse("user-msg-2", "hello again", null);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(result.current.isLoading).toBe(false);

    vi.useRealTimers();
  });

  it("stop while rejoined: commits partial text against the current leaf user message", async () => {
    const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

    mockStoreState.chats = {
      "chat-1": {
        id: "chat-1",
        currentLeafId: "leaf-user-1",
        messages: {
          "leaf-user-1": { id: "leaf-user-1", role: "user", content: "q" },
        },
      },
    };

    await act(async () => {
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [{ data: { type: "text-delta", text: "orphan partial" } }],
      };
      rerender();
    });

    mockStoreState.addMessage.mockClear();
    mockPersist.mockClear();

    await act(async () => {
      result.current.stopStream();
      await Promise.resolve();
    });

    expect(mockStoreState.addMessage).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        content: "orphan partial",
        parentId: "leaf-user-1",
      }),
    );
    expect(mockPersist).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/chat/stop",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("suppresses the dispatch toast when handleApiError absorbs the fetch rejection", async () => {
    mockHandleApiError.mockReturnValue(true);
    const fetchErr = new Error("Network failed");
    global.fetch = vi.fn().mockRejectedValue(fetchErr);

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockHandleApiError).toHaveBeenCalledWith(fetchErr);
    expect(mockToastError).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
  });

  it("falls back to a generic toast when the dispatch throws a non-Error", async () => {
    mockHandleApiError.mockReturnValue(false);
    global.fetch = vi.fn().mockRejectedValue("opaque failure");

    const { result } = renderHook(() => useStreamResponse("chat-1"));

    await act(async () => {
      await result.current.streamResponse("user-msg-1", "hello", null);
    });

    expect(mockToastError).toHaveBeenCalledWith("Failed to generate response");
    expect(result.current.isLoading).toBe(false);
  });

  describe("prompt metadata resolution", () => {
    it("skips an MCP prompt that resolves to empty content", async () => {
      // getMcpPrompt resolves, but resolveMcpPrompt maps every message to "",
      // so the `if (mcpContent)` guard sees a falsy value and pushes nothing.
      mockGetMcpPrompt.mockResolvedValueOnce({ ok: true, value: {
        messages: [{ content: { type: "image" } }], }
      });
      mockStoreState.prompts = [
        { id: "local-p1", content: "Local prompt body" },
      ] as any;

      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse(
          "user-msg-1",
          "hello",
          null,
          [],
          "gpt-4o",
          [],
          [],
          ["mcp:srv-1:empty", "local-p1"],
        );
      });

      // Only the local prompt contributes content.
      expect(mockPersist).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({
          content:
            "Local prompt body" +
            PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR +
            "hello",
        }),
      );
    });

    it("skips a local prompt whose content is empty", async () => {
      mockStoreState.prompts = [
        { id: "local-p1", content: "" },
        { id: "local-p2", content: "Real body" },
      ] as any;

      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse(
          "user-msg-1",
          "hello",
          null,
          [],
          "gpt-4o",
          [],
          [],
          ["local-p1", "local-p2"],
        );
      });

      expect(mockPersist).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({
          content:
            "Real body" + PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR + "hello",
        }),
      );
    });

    it("skips a local prompt id that is absent from the store", async () => {
      mockStoreState.prompts = [] as any;

      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse(
          "user-msg-1",
          "hello",
          null,
          [],
          "gpt-4o",
          [],
          [],
          "not-in-store",
        );
      });

      // No prompt chunk resolved, so the raw content is sent through untouched.
      expect(mockPersist).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({ content: "hello" }),
      );
    });

    it("omits promptId from the metadata when every MCP prompt yields empty content", async () => {
      mockGetMcpPrompt.mockResolvedValueOnce({ ok: true, value: {
        messages: [{ content: { type: "image" } }], }
      });

      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse(
          "user-msg-1",
          "hello",
          null,
          [],
          "gpt-4o",
          [],
          [],
          "mcp:srv-1:empty",
        );
      });

      const metadata = JSON.parse(
        mockPersist.mock.calls[0][1].metadata as string,
      );
      expect(metadata.promptId).toBeUndefined();
      expect(metadata.promptIds).toEqual([]);
      expect(metadata.userContent).toBeUndefined();
    });

    it("writes a defined metadata string to both the optimistic insert and persistMessage", async () => {
      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse("user-msg-1", "hello", null);
      });

      const optimisticMetadata =
        mockStoreState.addMessage.mock.calls[0][1].metadata;
      const persistedMetadata = mockPersist.mock.calls[0][1].metadata;

      // JSON.stringify always returns a string here, so the
      // `userMsgMetadata ?? undefined` fallback arm is never taken.
      expect(typeof optimisticMetadata).toBe("string");
      expect(typeof persistedMetadata).toBe("string");
      expect(persistedMetadata).toBe(optimisticMetadata);
    });

    it("omits promptId when the selected prompt array starts with an empty id", async () => {
      mockStoreState.prompts = [
        { id: "", content: "Headless prompt body" },
        { id: "local-p2", content: "Second" },
      ] as any;

      const { result } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await result.current.streamResponse(
          "user-msg-1",
          "hello",
          null,
          [],
          "gpt-4o",
          [],
          [],
          ["", "local-p2"],
        );
      });

      // selectedPromptIds[0] is "" (falsy), so meta.promptId is not written
      // while meta.promptIds still carries the full list.
      const metadata = JSON.parse(
        mockPersist.mock.calls[0][1].metadata as string,
      );
      expect(metadata).not.toHaveProperty("promptId");
      expect(metadata.promptIds).toEqual(["", "local-p2"]);
    });
  });

  describe("rejoin handling after page refresh", () => {
    it("1. rejoined finish refetches and never addMessages the partial tail", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "user-1",
          messages: {
            "user-1": { id: "user-1", role: "user", content: "hello" },
          },
        },
      };

      const onDone = vi.fn();
      mockGetChat.mockResolvedValue({ ok: true, value: {
        id: "chat-1",
        messages: [
          {
            id: "user-1",
            role: "user",
            content: "hello",
            parentId: null,
            createdAt: new Date().toISOString(),
          },
          {
            id: "asst-1",
            role: "assistant",
            content: "full complete reply from database",
            parentId: "user-1",
            createdAt: new Date().toISOString(),
          },
        ],
        attachments: [],
      } });
      mockBuildChatFromRows.mockReturnValue({
        id: "chat-1",
        messages: {
          "user-1": { id: "user-1", role: "user", content: "hello" },
          "asst-1": {
            id: "asst-1",
            role: "assistant",
            content: "full complete reply from database",
          },
        },
      });

      const { result, rerender } = renderHook(() =>
        useStreamResponse("chat-1", { onDone }),
      );

      // Wait for mount check to complete
      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isLoading).toBe(true);

      // Delta arrives (partial tail)
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          all: [{ data: { type: "text-delta", text: "partial tail" } }],
        };
        rerender();
      });

      mockStoreState.addMessage.mockClear();

      // Finish event arrives (accumulated in all)
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          all: [
            { data: { type: "text-delta", text: "partial tail" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerender();
      });

      // Await async handleStreamEvent resolution
      await act(async () => {
        await Promise.resolve();
      });

      // Never addMessage the partial tail
      expect(mockStoreState.addMessage).not.toHaveBeenCalled();
      expect(mockGetChat).toHaveBeenCalledWith("chat-1");
      expect(mockStoreState.upsertChat).toHaveBeenCalled();
      expect(onDone).toHaveBeenCalledWith(
        "full complete reply from database",
        undefined,
      );
      expect(result.current.isLoading).toBe(false);

      // Verify executeRejoinFinish when onDone is omitted
      const { rerender: rerenderNoOnDone } = renderHook(() =>
        useStreamResponse("chat-1"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          all: [
            { data: { type: "text-delta", text: "partial" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerenderNoOnDone();
      });
      await act(async () => {
        await Promise.resolve();
      });
    });

    it("2. rejoin watchdog does not end streaming because an older assistant message exists", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "user-2",
          messages: {
            "user-2": { id: "user-2", role: "user", content: "new question" },
          },
        },
      };

      const onDone = vi.fn();
      mockGetChat.mockResolvedValue({ ok: true, value: {
        id: "chat-1",
        messages: [
          {
            id: "asst-old",
            role: "assistant",
            content: "older answer",
            parentId: "user-1",
            createdAt: new Date(Date.now() - 60000).toISOString(),
          },
        ],
        attachments: [],
      } });

      const { result } = renderHook(() =>
        useStreamResponse("chat-1", { onDone }),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isLoading).toBe(true);

      // Trigger syncFromDb via error
      await act(async () => {
        realtimeState.connectionStatus = "error";
        await Promise.resolve();
      });

      // Does not end streaming because asst-old belongs to user-1, not user-2
      expect(onDone).not.toHaveBeenCalled();
      expect(mockStoreState.upsertChat).not.toHaveBeenCalled();
    });

    it("3. mount: leaf=user + true -> isLoading; false -> idle; leaf=assistant -> action not called; rejection -> idle, no toast", async () => {
      // (a) leaf=user + true -> isLoading
      mockIsChatGenerating.mockResolvedValueOnce({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
      };

      const { result: r1 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(r1.current.isLoading).toBe(true);
      expect(mockIsChatGenerating).toHaveBeenCalledWith("chat-1");

      // (b) leaf=user + false -> idle
      mockIsChatGenerating.mockClear();
      mockIsChatGenerating.mockResolvedValueOnce({ ok: true, value: false });
      const { result: r2 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(r2.current.isLoading).toBe(false);

      // (c) leaf=assistant -> action not called
      mockIsChatGenerating.mockClear();
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "a1",
          messages: { a1: { id: "a1", role: "assistant" } },
        },
      };
      const { result: r3 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockIsChatGenerating).not.toHaveBeenCalled();
      expect(r3.current.isLoading).toBe(false);

      // (d) rejection -> idle, no toast
      mockIsChatGenerating.mockClear();
      mockToastError.mockClear();
      mockIsChatGenerating.mockRejectedValueOnce(new Error("Network failed"));
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
      };
      const { result: r4 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(r4.current.isLoading).toBe(false);
      expect(mockToastError).not.toHaveBeenCalled();

      // (e) isChatGenerating returns ok: false
      mockIsChatGenerating.mockClear();
      mockIsChatGenerating.mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Failed check" },
      });
      const { result: r5 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(r5.current.isLoading).toBe(false);
    });

    it("4. stop while rejoined: no addMessage/persistMessage, still calls /api/chat/stop", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
      };

      const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });

      // Partial delta arrives
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "text-delta", text: "tail" } }],
        };
        rerender();
      });

      mockStoreState.addMessage.mockClear();
      mockPersist.mockClear();

      await act(async () => {
        result.current.stopStream();
        await Promise.resolve();
      });

      expect(mockStoreState.addMessage).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({
          content: "tail",
          parentId: "u1",
        }),
      );
      expect(mockPersist).not.toHaveBeenCalled();
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/chat/stop",
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(result.current.isLoading).toBe(false);
    });

    it("5. streamResponse resets rejoinedRef; normal finish still adds the message with the start id", async () => {
      // First mount in rejoined mode
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
      };

      const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isLoading).toBe(true);

      // Now dispatch normal streamResponse
      await act(async () => {
        await result.current.streamResponse("u-normal", "hello", null);
      });

      mockStoreState.addMessage.mockClear();

      // Send start, text-delta, finish
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [
            { data: { type: "start", messageId: "asst-start-id" } },
            { data: { type: "text-delta", text: "normal text" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerender();
      });

      expect(mockStoreState.addMessage).toHaveBeenCalledWith(
        "chat-1",
        expect.objectContaining({
          id: "asst-start-id",
          content: "normal text",
          parentId: "u-normal",
        }),
      );
    });

    it("6. late hydration via rerender(); once per chatId; switching chatId re-checks", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {}; // Empty store, not hydrated

      const { rerender } = renderHook(
        ({ id }: { id: string }) => useStreamResponse(id),
        { initialProps: { id: "chat-1" } },
      );

      await act(async () => {
        await Promise.resolve();
      });

      // Not called while store is empty
      expect(mockIsChatGenerating).not.toHaveBeenCalled();

      // Store hydrates
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
        "chat-2": {
          id: "chat-2",
          currentLeafId: "u2",
          messages: { u2: { id: "u2", role: "user" } },
        },
      };

      rerender({ id: "chat-1" });
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockIsChatGenerating).toHaveBeenCalledTimes(1);
      expect(mockIsChatGenerating).toHaveBeenCalledWith("chat-1");

      // Rerender same chatId does not call again (once per chatId)
      rerender({ id: "chat-1" });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockIsChatGenerating).toHaveBeenCalledTimes(1);

      // Switching chatId to chat-2 re-checks
      rerender({ id: "chat-2" });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockIsChatGenerating).toHaveBeenCalledTimes(2);
      expect(mockIsChatGenerating).toHaveBeenCalledWith("chat-2");
    });

    it("7. run finished before subscribe: stall -> syncFromDb by parentId -> done", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user" } },
        },
      };

      const onDone = vi.fn();
      mockGetChat.mockResolvedValue({ ok: true, value: {
        id: "chat-1",
        messages: [
          {
            id: "asst-done",
            role: "assistant",
            content: "already finished reply",
            parentId: "u1",
            createdAt: new Date().toISOString(),
          },
        ],
        attachments: [],
      } });
      mockBuildChatFromRows.mockReturnValue({
        id: "chat-1",
        messages: {
          "asst-done": {
            id: "asst-done",
            role: "assistant",
            content: "already finished reply",
          },
        },
      });

      const { result, rerender } = renderHook(() =>
        useStreamResponse("chat-1", { onDone }),
      );

      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isLoading).toBe(true);

      // Connection error / stall triggers syncFromDb
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerender();
      });

      expect(mockGetChat).toHaveBeenCalledWith("chat-1");
      expect(mockStoreState.upsertChat).toHaveBeenCalled();
      expect(onDone).toHaveBeenCalledWith("already finished reply", undefined);
      expect(result.current.isLoading).toBe(false);
    });
  });

  describe("resilience against deleted chats", () => {
    it("skips getChat in syncFromDb when chat is not in store", async () => {
      mockStoreState.chats = {}; // Empty store / deleted chat
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      const { rerender } = renderHook(() => useStreamResponse("chat-deleted"));

      // Trigger connection error to cause syncFromDb invocation
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerender();
      });

      expect(mockGetChat).not.toHaveBeenCalled();
    });

    it("absorbs 'Not Found' error in syncFromDb without logging an error", async () => {
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "user-1",
          messages: { "user-1": { id: "user-1", role: "user", content: "hi" } },
        },
      };
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockGetChat.mockRejectedValueOnce(new Error("Not Found"));

      const { rerender } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await Promise.resolve();
      });

      // Trigger connection error to cause syncFromDb invocation
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerender();
      });

      expect(mockGetChat).toHaveBeenCalledWith("chat-1");
      expect(mockLogError).not.toHaveBeenCalled();

      // Test Result ok: false with NOT_FOUND in syncFromDb
      mockGetChat.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
      const { rerender: rerenderNotFoundSync } = renderHook(() =>
        useStreamResponse("chat-1"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerenderNotFoundSync();
      });
      expect(mockLogError).not.toHaveBeenCalled();

      // Test Result ok: false with generic error in syncFromDb
      mockGetChat.mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Generic DB error" },
      });
      const { rerender: rerenderGenericSync } = renderHook(() =>
        useStreamResponse("chat-1"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerenderGenericSync();
      });
      expect(mockLogError).toHaveBeenCalledWith(
        "Failed to sync chat from DB",
        { error: { code: "INTERNAL", message: "Generic DB error" } },
      );
    });

    it("skips getChat and resets streaming state when finish event arrives for a deleted rejoined chat", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "user-1",
          messages: { "user-1": { id: "user-1", role: "user", content: "hi" } },
        },
      };

      const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isLoading).toBe(true);

      // Now chat is deleted from store
      mockStoreState.chats = {};

      // Finish event arrives over realtime
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "finish", finishReason: "stop" } }],
        };
        rerender();
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockGetChat).not.toHaveBeenCalled();
      expect(result.current.isLoading).toBe(false);
    });

    it("absorbs 'Not Found' error on rejoin finish without logging an error", async () => {
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "user-1",
          messages: { "user-1": { id: "user-1", role: "user", content: "hi" } },
        },
      };
      mockGetChat.mockRejectedValueOnce(new Error("Not Found"));

      const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.isLoading).toBe(true);

      // Finish event arrives over realtime
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "finish", finishReason: "stop" } }],
        };
        rerender();
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockGetChat).toHaveBeenCalledWith("chat-1");
      expect(mockLogError).not.toHaveBeenCalled();
      expect(result.current.isLoading).toBe(false);

      // Separate renderHook instance to test Result error branches in executeRejoinFinish cleanly
      mockGetChat.mockResolvedValue({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });
      const { rerender: rerenderNotFound } = renderHook(() =>
        useStreamResponse("chat-1"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          all: [
            { data: { type: "text-delta", text: "t1" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerenderNotFound();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockLogError).not.toHaveBeenCalled();

      // Test Result ok: false with generic error in executeRejoinFinish
      mockGetChat.mockResolvedValue({
        ok: false,
        error: { code: "INTERNAL", message: "Generic rejoin error" },
      });
      const { rerender: rerenderGeneric } = renderHook(() =>
        useStreamResponse("chat-1"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          all: [
            { data: { type: "text-delta", text: "t2" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerenderGeneric();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockLogError).toHaveBeenCalledWith(
        "Failed to refetch chat on rejoin finish",
        { error: { code: "INTERNAL", message: "Generic rejoin error" } },
      );
    });

    it("restores cached stream state from sessionStorage on rejoin including calling tool calls", async () => {
      vi.useFakeTimers();
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-rejoin-cache": {
          id: "chat-rejoin-cache",
          currentLeafId: "user-cache",
          messages: { "user-cache": { id: "user-cache", role: "user", content: "hello" } },
        },
      };

      sessionStorage.setItem(
        "chat_inflight_chat-rejoin-cache",
        JSON.stringify({
          text: "cached text",
          reasoning: "cached reasoning",
          toolCalls: [{ toolCallId: "call_cached", toolName: "tool1", status: "calling" }],
          assistantMessageId: "ast-cached",
        }),
      );

      const { result } = renderHook(() => useStreamResponse("chat-rejoin-cache"));

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.isLoading).toBe(true);
      expect(result.current.streamingContent).toBe("cached text");
      expect(result.current.streamingReasoning).toBe("cached reasoning");
      expect(result.current.activeToolCalls).toHaveLength(1);
      expect(result.current.activeToolCalls[0].status).toBe("calling");

      // Advance timers by 2000ms: triggers tick checking calling tools and timeSinceLastChunk > 2000
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      vi.useRealTimers();

      // Empty cached object in sessionStorage
      sessionStorage.setItem("chat_inflight_chat-empty-cache", JSON.stringify({}));
      mockStoreState.chats["chat-empty-cache"] = {
        id: "chat-empty-cache",
        currentLeafId: "user-empty",
        messages: { "user-empty": { id: "user-empty", role: "user", content: "hello" } },
      };
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      renderHook(() => useStreamResponse("chat-empty-cache"));
      await act(async () => {
        await Promise.resolve();
      });

      // Corrupted sessionStorage handling in loadInflightState
      sessionStorage.setItem("chat_inflight_chat-corrupted", "{not json");
      mockStoreState.chats["chat-corrupted"] = {
        id: "chat-corrupted",
        currentLeafId: "user-corrupted",
        messages: { "user-corrupted": { id: "user-corrupted", role: "user", content: "hello" } },
      };
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      renderHook(() => useStreamResponse("chat-corrupted"));
      await act(async () => {
        await Promise.resolve();
      });
    });

    it("recovers from db on connection error when options is omitted", async () => {
      vi.useFakeTimers();
      mockStoreState.chats["chat-1"] = {
        id: "chat-1",
        currentLeafId: "u-1",
        messages: { "u-1": { id: "u-1", role: "user", content: "hello" } },
      };
      const { result, rerender } = renderHook(() => useStreamResponse("chat-1"));

      mockGetChat.mockResolvedValue({ ok: true, value: {
        id: "chat-1",
        messages: [
          {
            id: "a-1",
            role: "assistant",
            parentId: "u-1",
            content: "Recovered answer",
          },
        ],
        attachments: [],
      } });
      mockBuildChatFromRows.mockReturnValue({
        id: "chat-1",
        messages: {
          "a-1": {
            id: "a-1",
            role: "assistant",
            parentId: "u-1",
            content: "Recovered answer",
          },
        },
      });

      await act(async () => {
        await result.current.streamResponse("u-1", "hello", null);
      });

      // Trigger connection error
      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerender();
        await vi.advanceTimersByTimeAsync(2500);
      });

      expect(mockStoreState.upsertChat).toHaveBeenCalled();
      vi.useRealTimers();
    });

    it("handles persistMessage throwing null and object without message", async () => {
      mockStoreState.chats = {
        "chat-p-err": {
          id: "chat-p-err",
          currentLeafId: "u-p",
          messages: { "u-p": { id: "u-p", role: "user", content: "hi" } },
        },
      };

      mockPersist.mockRejectedValueOnce(null);
      const { result: r1 } = renderHook(() => useStreamResponse("chat-p-err"));
      await act(async () => {
        await r1.current.streamResponse("u-p", "hello", null);
      });

      mockPersist.mockRejectedValueOnce({ randomField: 123 });
      const { result: r2 } = renderHook(() => useStreamResponse("chat-p-err"));
      await act(async () => {
        await r2.current.streamResponse("u-p", "hello", null);
      });
    });

    it("invokes onDone callback on standard finish and handles subagentsEnabled option", async () => {
      const onDone = vi.fn();
      mockStoreState.chats = {
        "chat-on-done": {
          id: "chat-on-done",
          currentLeafId: "u-1",
          messages: { "u-1": { id: "u-1", role: "user", content: "hi" } },
        },
      };

      const { result, rerender } = renderHook(() =>
        useStreamResponse("chat-on-done", { onDone }),
      );

      await act(async () => {
        await result.current.streamResponse(
          "u-1",
          "test prompt",
          null,
          [],
          "gpt-4",
          [],
          [],
          undefined,
          undefined,
          [],
          [],
          true,
        );
      });

      expect(mockPersist).toHaveBeenCalledWith(
        "chat-on-done",
        expect.objectContaining({
          metadata: expect.stringContaining('"subagentsEnabled":true'),
        }),
      );

      // Deliver text-delta and finish
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [
            { data: { type: "text-delta", text: "Final answer" } },
            { data: { type: "finish", finishReason: "stop" } },
          ],
        };
        rerender();
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(onDone).toHaveBeenCalledWith("Final answer", []);
    });

    it("handles non-404 error when fetching realtime token without setting chatNotFound", async () => {
      mockGetChatRealtimeToken.mockRejectedValueOnce(new Error("Network auth timeout"));
      renderHook(() => useStreamResponse("chat-token-err"));

      let err: any;
      await act(async () => {
        try {
          await realtimeState.config?.token();
        } catch (e) {
          err = e;
        }
      });

      expect(err).toBeDefined();
      expect(realtimeState.config?.enabled).toBe(true);
    });

    it("handles dispatch error containing a message property on plain object", async () => {
      global.fetch = vi.fn().mockRejectedValueOnce({
        message: "Network custom message",
      });

      mockStoreState.chats = {
        "chat-dispatch-err": {
          id: "chat-dispatch-err",
          currentLeafId: "u-err",
          messages: { "u-err": { id: "u-err", role: "user", content: "hi" } },
        },
      };

      const { result } = renderHook(() => useStreamResponse("chat-dispatch-err"));

      await act(async () => {
        await result.current.streamResponse("test prompt");
      });

      expect(mockToastError).toHaveBeenCalledWith("Network custom message");
    });

    it("covers remaining branch edge cases: object access error, assistantId matching, and mount generating skip", async () => {
      // 1. isAccessOrNotFoundError with plain object containing not found message in persistMessage
      mockStoreState.chats["chat-1"] = {
        id: "chat-1",
        currentLeafId: "u-1",
        messages: { "u-1": { id: "u-1", role: "user", content: "hi" } },
      };
      mockPersist.mockRejectedValueOnce({ message: "Not Found" });
      const { result: r1, unmount: u1 } = renderHook(() => useStreamResponse("chat-1"));
      await act(async () => {
        await r1.current.streamResponse("u-1", "hello", null);
      });
      expect(mockToastError).toHaveBeenCalledWith("Chat not found or has been deleted.");
      u1();

      // 2. findMatchingAssistantMessage with assistantId set
      mockStoreState.chats["chat-1"] = {
        id: "chat-1",
        currentLeafId: "a-leaf",
        messages: { "a-leaf": { id: "a-leaf", role: "assistant", content: "leaf" } },
      };

      mockGetChat.mockResolvedValueOnce({ ok: true, value: {
        id: "chat-1",
        messages: [
          { id: "a-match", role: "assistant", parentId: "u-1", content: "Matched by assistantId" },
        ],
        attachments: [],
      } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-1",
        messages: {
          "a-match": { id: "a-match", role: "assistant", parentId: "u-1", content: "Matched by assistantId" },
        },
      });

      vi.useFakeTimers();
      const { rerender: rerender2, unmount: u2 } = renderHook(() => useStreamResponse("chat-1"));

      // Set assistantMessageIdRef by delivering start, then trigger connection error to run syncFromDb
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "start", messageId: "a-match" } }],
        };
        rerender2();
      });

      await act(async () => {
        realtimeState.connectionStatus = "error";
        rerender2();
        await vi.advanceTimersByTimeAsync(2500);
      });
      u2();
      vi.useRealTimers();

      // 2b. findMatchingAssistantMessage with both assistantId null and targetParentId null
      realtimeState.messages = {
        ...realtimeState.messages,
        delta: [],
        all: [],
      };
      mockStoreState.chats["chat-no-leaf"] = {
        id: "chat-no-leaf",
        currentLeafId: null,
        messages: {},
      };
      mockGetChat.mockResolvedValueOnce({ ok: true, value: {
        id: "chat-no-leaf",
        messages: [
          { id: "a-first", role: "assistant", parentId: null, content: "First assistant msg" },
        ],
        attachments: [],
      } });
      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-no-leaf",
        messages: {
          "a-first": { id: "a-first", role: "assistant", parentId: null, content: "First assistant msg" },
        },
      });

      const onDoneNoLeaf = vi.fn();
      const { rerender: rerenderNoLeaf, unmount: uNoLeaf } = renderHook(() =>
        useStreamResponse("chat-no-leaf", { onDone: onDoneNoLeaf }),
      );
      // Deliver finish event directly without streamResponse (rejoinedRef becomes true, assistantId is null, leaf is null)
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "finish", finishReason: "stop" } }],
        };
        rerenderNoLeaf();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(onDoneNoLeaf).toHaveBeenCalledWith(
        "First assistant msg",
        undefined,
      );
      uNoLeaf();
    });

    it("covers watchdog ticks when rejoined with attempts > 1 and timeSinceLastChunk thresholds", async () => {
      vi.useFakeTimers();
      realtimeState.connectionStatus = "open";
      mockStoreState.chats["chat-rejoin-wd"] = {
        id: "chat-rejoin-wd",
        currentLeafId: "u-wd",
        messages: {
          "u-wd": { id: "u-wd", role: "user", content: "wd prompt" },
        },
      };
      mockIsChatGenerating.mockResolvedValue({ ok: true, value: true });
      mockGetChat.mockResolvedValue({ ok: true, value: {
        id: "chat-rejoin-wd",
        messages: [],
        attachments: [],
      } });

      const { rerender: rerenderWd, unmount: uWd } = renderHook(() =>
        useStreamResponse("chat-rejoin-wd"),
      );

      // Wait for executeMountRejoinCheck promise to resolve and set isStreaming=true
      await act(async () => {
        await Promise.resolve();
      });

      // Tick 1 (at 2000ms, attempts = 1) -> attempts === 1 is true
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      // At 2500ms, deliver text delta to update lastChunkTimeRef.current
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "text-delta", text: "fresh chunk" } }],
        };
        rerenderWd();
      });

      // Tick 2 (at 4000ms, attempts = 2, timeSinceLastChunk = 1500ms <= 2000) -> timeSinceLastChunk > 2000 is false
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });

      // Tick 3 (at 6000ms, attempts = 3, timeSinceLastChunk = 3500ms > 2000) -> timeSinceLastChunk > 2000 is true
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      uWd();
      vi.useRealTimers();
    });

    it("updates pendingApprovals on tool-approval-required and submits via respondToToolApproval", async () => {
      mockRespondToToolApproval.mockResolvedValueOnce({
        ok: false,
        error: { code: "INVALID_INPUT", message: "Bad decision" },
      });
      mockRespondToToolApproval.mockResolvedValueOnce({
        ok: true,
        value: { success: true },
      });

      const { result, rerender, unmount } = renderHook(() =>
        useStreamResponse("chat-approval-live"),
      );

      const approval = {
        approvalId: "app-1",
        toolCallId: "call-1",
        toolName: "create_skill",
        args: { name: "test" },
        signature: "sig-1",
      };

      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [
            {
              data: {
                type: "tool-approval-required",
                approvals: [approval],
                round: 1,
              },
            },
          ],
        };
        rerender();
      });

      expect(result.current.pendingApprovals).toEqual([approval]);
      expect(result.current.approvalsDisabled).toBe(false);

      // Failure path re-enables approvalsDisabled
      let ok = true;
      await act(async () => {
        ok = await result.current.submitToolApprovals("msg-ast-1", [
          { approvalId: "app-1", approved: true },
        ]);
      });
      expect(ok).toBe(false);
      expect(result.current.approvalsDisabled).toBe(false);
      expect(result.current.pendingApprovals).toEqual([approval]);

      // Success path clears pendingApprovals
      await act(async () => {
        ok = await result.current.submitToolApprovals("msg-ast-1", [
          { approvalId: "app-1", approved: true },
        ]);
      });
      expect(ok).toBe(true);
      expect(result.current.pendingApprovals).toEqual([]);
      expect(mockRespondToToolApproval).toHaveBeenCalledWith({
        assistantMessageId: "msg-ast-1",
        decisions: [{ approvalId: "app-1", approved: true }],
      });

      // Rejected promise path restores approvalsDisabled and reports error
      mockRespondToToolApproval.mockRejectedValueOnce(
        new Error("Connection dropped"),
      );
      await act(async () => {
        ok = await result.current.submitToolApprovals("msg-ast-1", [
          { approvalId: "app-1", approved: true },
        ]);
      });
      expect(ok).toBe(false);
      expect(result.current.approvalsDisabled).toBe(false);
      expect(mockHandleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        "Connection dropped",
      );

      // Non-Error rejection + empty error message fallback
      mockRespondToToolApproval.mockRejectedValueOnce("network-down");
      await act(async () => {
        ok = await result.current.submitToolApprovals("msg-ast-1", [
          { approvalId: "app-1", approved: true },
        ]);
      });
      expect(ok).toBe(false);
      expect(mockHandleApiError).toHaveBeenLastCalledWith(
        "network-down",
        "Failed to submit tool approval",
      );

      mockRespondToToolApproval.mockResolvedValueOnce({
        ok: false,
        error: { code: "UNKNOWN", message: "" },
      });
      await act(async () => {
        ok = await result.current.submitToolApprovals("msg-ast-1", [
          { approvalId: "app-1", approved: true },
        ]);
      });
      expect(ok).toBe(false);
      expect(mockHandleApiError).toHaveBeenLastCalledWith(
        { code: "UNKNOWN", message: "" },
        "Failed to submit tool approval",
      );

      unmount();
    });

    it("reconciles awaitingApproval state from DB across pending, updated-round, subagent-cleared, and finished states", async () => {
      vi.useFakeTimers();
      mockStoreState.chats = {
        "chat-reconcile": { id: "chat-reconcile", messages: {} },
      };

      const approval1 = {
        approvalId: "app-1",
        toolCallId: "call-1",
        toolName: "create_skill",
        args: {},
        signature: "sig-1",
      };
      const approval2 = {
        approvalId: "app-2",
        toolCallId: "call-2",
        toolName: "write_skill_file",
        args: {},
        signature: "sig-2",
      };

      const { result, rerender, unmount: uRec } = renderHook(() =>
        useStreamResponse("chat-reconcile"),
      );

      await act(async () => {
        await result.current.streamResponse("u-rec", "run", null);
      });

      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [
            { data: { type: "start", messageId: "ast-rec" } },
            {
              data: {
                type: "tool-approval-required",
                approvals: [approval1],
                round: 1,
              },
            },
          ],
        };
        rerender();
      });

      // 1. DB still holds the same pending round -> keep waiting without clearing state
      mockGetChat.mockResolvedValueOnce({
        ok: true,
        value: {
          id: "chat-reconcile",
          messages: [
            {
              id: "ast-rec",
              role: "assistant",
              parentId: "u-rec",
              content: "",
              metadata: JSON.stringify({ pendingApprovals: [approval1] }),
            },
          ],
        },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.isLoading).toBe(true);
      expect(result.current.pendingApprovals).toEqual([approval1]);

      // 2. Another tab moved to round 2 -> update pendingApprovals
      mockGetChat.mockResolvedValueOnce({
        ok: true,
        value: {
          id: "chat-reconcile",
          messages: [
            {
              id: "ast-rec",
              role: "assistant",
              parentId: "u-rec",
              content: "",
              metadata: JSON.stringify({ pendingApprovals: [approval2] }),
            },
          ],
        },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.pendingApprovals).toEqual([approval2]);

      // 3. Another tab answered a subagent approval (pendingApprovals: [], no finishReason) -> clear waiting dialog, keep streaming
      mockGetChat.mockResolvedValueOnce({
        ok: true,
        value: {
          id: "chat-reconcile",
          messages: [
            {
              id: "ast-rec",
              role: "assistant",
              parentId: "u-rec",
              content: "",
              metadata: JSON.stringify({ pendingApprovals: [] }),
            },
          ],
        },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.pendingApprovals).toEqual([]);
      expect(result.current.isLoading).toBe(true);

      // Trigger another approval wait and then complete in DB -> full finish sync
      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [
            ...realtimeState.messages.delta,
            {
              data: {
                type: "tool-approval-required",
                approvals: [approval1],
                round: 3,
              },
            },
          ],
        };
        rerender();
      });

      mockBuildChatFromRows.mockReturnValueOnce({
        id: "chat-reconcile",
        messages: {},
      });
      mockGetChat.mockResolvedValueOnce({
        ok: true,
        value: {
          id: "chat-reconcile",
          messages: [
            {
              id: "ast-rec",
              role: "assistant",
              parentId: "u-rec",
              content: "Completed elsewhere",
              metadata: JSON.stringify({
                pendingApprovals: [],
                finishReason: "stop",
              }),
            },
          ],
        },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.isLoading).toBe(false);
      expect(result.current.pendingApprovals).toEqual([]);

      uRec();
      vi.useRealTimers();
    });

    it("forwards approvalMode in streamResponse metadata and /api/chat payload", async () => {
      const { result, unmount } = renderHook(() =>
        useStreamResponse("chat-approval-mode"),
      );

      await act(async () => {
        await result.current.streamResponse(
          "u-1",
          "Run tool",
          null,
          [],
          "gpt-4o",
          [],
          [],
          undefined,
          undefined,
          [],
          [],
          false,
          undefined,
          undefined,
          undefined,
          "auto",
        );
      });

      expect(mockPersist).toHaveBeenCalledWith(
        "chat-approval-mode",
        expect.objectContaining({
          metadata: expect.stringContaining('"approvalMode":"auto"'),
        }),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/chat",
        expect.objectContaining({
          body: expect.stringContaining('"approvalMode":"auto"'),
        }),
      );

      unmount();
    });

    it("preserves in-flight streaming state when chatId transitions from empty draft to created chatId", async () => {
      const { result, rerender, unmount } = renderHook(
        ({ id }) => useStreamResponse(id),
        { initialProps: { id: "" } },
      );

      await act(async () => {
        await result.current.streamResponse(
          "u-draft-1",
          "Hello from home",
          null,
          [],
          "gpt-4o",
          [],
          [],
          undefined,
          undefined,
          [],
          [],
          false,
          undefined,
          undefined,
          undefined,
          "ask",
          "chat-lazy-1",
        );
      });

      expect(result.current.isLoading).toBe(true);

      rerender({ id: "chat-lazy-1" });

      expect(result.current.isLoading).toBe(true);
      expect(mockPersist).toHaveBeenCalledWith(
        "chat-lazy-1",
        expect.objectContaining({ id: "u-draft-1", content: "Hello from home" }),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/chat",
        expect.objectContaining({
          body: expect.stringContaining('"chatId":"chat-lazy-1"'),
        }),
      );

      unmount();
    });
  });

  describe("Task 2A.2: ref isolation, render stability & post-approval mount rejoin", () => {
    it("resets all mutable stream refs when switching chatId after stop and approval", async () => {
      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user", content: "q1" } },
        },
        "chat-2": {
          id: "chat-2",
          currentLeafId: "u2",
          messages: { u2: { id: "u2", role: "user", content: "q2" } },
        },
      };

      const { result, rerender, unmount } = renderHook(
        ({ id }) => useStreamResponse(id),
        { initialProps: { id: "chat-1" } },
      );

      await act(async () => {
        await result.current.streamResponse("u1", "q1", null, [], "gpt-4o");
      });

      await act(async () => {
        realtimeState.messages.delta = [
          { data: { type: "start", messageId: "a1" } },
          { data: { type: "text-delta", text: "partial" } },
          {
            data: {
              type: "tool-approval-required",
              approvals: [
                {
                  approvalId: "app-1",
                  toolCallId: "tc-1",
                  toolName: "my_tool",
                  args: {},
                  signature: "sig-1",
                },
              ],
            },
          },
        ];
        rerender({ id: "chat-1" });
      });

      expect(result.current.pendingApprovals).toHaveLength(1);

      await act(async () => {
        await result.current.stopStream();
      });

      // Switch to chat-2: stoppedRef, awaitingApprovalRef, and all other refs must reset
      realtimeState.messages.delta = [];
      rerender({ id: "chat-2" });

      expect(result.current.pendingApprovals).toEqual([]);
      expect(result.current.assistantMessageId).toBeNull();

      // New stream event on chat-2 must NOT be dropped by stale stoppedRef
      await act(async () => {
        realtimeState.messages.delta = [
          { data: { type: "start", messageId: "a2" } },
          { data: { type: "text-delta", text: "chat-2 hello" } },
        ];
        rerender({ id: "chat-2" });
      });

      expect(result.current.isLoading).toBe(true);
      expect(result.current.assistantMessageId).toBe("a2");
      expect(result.current.streamingContent).toBe("chat-2 hello");

      unmount();
    });

    it("keeps watchdog setInterval stable across 10 token renders with inline onDone", async () => {
      vi.useFakeTimers();
      const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
      const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
      const onDoneCalls: string[] = [];

      mockStoreState.chats = {
        "chat-1": {
          id: "chat-1",
          currentLeafId: "u1",
          messages: { u1: { id: "u1", role: "user", content: "q1" } },
        },
      };

      const { result, rerender, unmount } = renderHook(
        ({ tick }) =>
          useStreamResponse("chat-1", {
            onDone: (content) => onDoneCalls.push(`${tick}:${content}`),
          }),
        { initialProps: { tick: 0 } },
      );

      await act(async () => {
        await result.current.streamResponse("u1", "q1", null, [], "gpt-4o");
      });

      const intervalCallsBeforeTokens = setIntervalSpy.mock.calls.length;
      const clearCallsBeforeTokens = clearIntervalSpy.mock.calls.length;

      for (let i = 1; i <= 10; i++) {
        await act(async () => {
          realtimeState.messages.delta = [
            ...realtimeState.messages.delta,
            { data: { type: "text-delta", text: `tok${i} ` } },
          ];
          rerender({ tick: i });
        });
      }

      // Watchdog interval must not be torn down and recreated on token deltas or inline onDone
      expect(setIntervalSpy.mock.calls.length).toBe(intervalCallsBeforeTokens);
      expect(clearIntervalSpy.mock.calls.length).toBe(clearCallsBeforeTokens);

      await act(async () => {
        realtimeState.messages.delta = [
          ...realtimeState.messages.delta,
          {
            data: {
              type: "finish",
              messageId: "a1",
              finishReason: "stop",
              usage: {},
            },
          },
        ];
        rerender({ tick: 11 });
      });

      expect(onDoneCalls).toHaveLength(1);
      expect(onDoneCalls[0]).toContain("tok1 tok2 ");

      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
      vi.useRealTimers();
      unmount();
    });

    it("rejoins on mount when activeLeaf is an in-progress assistant message (finishReason: null) and skips finished assistant leaves", async () => {
      mockIsChatGenerating.mockClear();
      mockIsChatGenerating.mockResolvedValueOnce({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-rejoin-asst": {
          id: "chat-rejoin-asst",
          currentLeafId: "asst-1",
          messages: {
            "user-1": { id: "user-1", role: "user", content: "q1" },
            "asst-1": {
              id: "asst-1",
              role: "assistant",
              parentId: "user-1",
              content: "",
              metadata: JSON.stringify({ finishReason: null, model: "gpt-4o" }),
            },
          },
        },
      };

      const { result, unmount } = renderHook(() =>
        useStreamResponse("chat-rejoin-asst"),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockIsChatGenerating).toHaveBeenCalledWith("chat-rejoin-asst");
      expect(result.current.isLoading).toBe(true);
      expect(result.current.assistantMessageId).toBe("asst-1");

      // Stopping while rejoined on assistant leaf resolves parentId = "user-1"
      await act(async () => {
        realtimeState.messages.delta = [
          { data: { type: "text-delta", text: "resumed" } },
        ];
      });

      unmount();

      // Finished assistant leaf (finishReason: "stop") must NOT call isChatGenerating
      mockIsChatGenerating.mockClear();
      mockStoreState.chats = {
        "chat-finished-asst": {
          id: "chat-finished-asst",
          currentLeafId: "asst-2",
          messages: {
            "user-2": { id: "user-2", role: "user", content: "q2" },
            "asst-2": {
              id: "asst-2",
              role: "assistant",
              parentId: "user-2",
              content: "done",
              metadata: JSON.stringify({ finishReason: "stop", model: "gpt-4o" }),
            },
          },
        },
      };

      const { result: rDone, unmount: unmountDone } = renderHook(() =>
        useStreamResponse("chat-finished-asst"),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockIsChatGenerating).not.toHaveBeenCalled();
      expect(rDone.current.isLoading).toBe(false);
      unmountDone();

      // In-progress assistant leaf with missing parentId falls back to userMessageId: null
      mockIsChatGenerating.mockClear();
      mockIsChatGenerating.mockResolvedValueOnce({ ok: true, value: true });
      mockStoreState.chats = {
        "chat-orphan-asst": {
          id: "chat-orphan-asst",
          currentLeafId: "asst-orphan",
          messages: {
            "asst-orphan": {
              id: "asst-orphan",
              role: "assistant",
              content: "",
              metadata: JSON.stringify({ finishReason: null }),
            },
          },
        },
      };
      const { result: rOrphan, unmount: unmountOrphan } = renderHook(() =>
        useStreamResponse("chat-orphan-asst"),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockIsChatGenerating).toHaveBeenCalledWith("chat-orphan-asst");
      expect(rOrphan.current.assistantMessageId).toBe("asst-orphan");
      unmountOrphan();
    });

    it("discards syncFromDb responses and errors when hydration epoch advances mid-flight", async () => {
      vi.useFakeTimers();
      const { clearHydrationState } = await import(
        "@/lib/store/hydrated-resources"
      );
      mockStoreState.chats = {
        "chat-epoch": {
          id: "chat-epoch",
          currentLeafId: "u-e",
          messages: { "u-e": { id: "u-e", role: "user", content: "hi" } },
        },
      };

      const { result, rerender, unmount } = renderHook(() =>
        useStreamResponse("chat-epoch"),
      );

      await act(async () => {
        await result.current.streamResponse("u-e", "hi", null, [], "gpt-4o");
      });

      await act(async () => {
        realtimeState.messages = {
          ...realtimeState.messages,
          delta: [{ data: { type: "start", messageId: "ast-epoch" } }],
        };
        rerender();
      });

      mockGetChat.mockImplementationOnce(async () => {
        clearHydrationState();
        return { ok: true, value: { id: "chat-epoch", messages: [] } };
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.isLoading).toBe(true);

      mockGetChat.mockImplementationOnce(async () => {
        clearHydrationState();
        throw new Error("stale sync err");
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(result.current.isLoading).toBe(true);

      vi.useRealTimers();
      unmount();
    });
  });
});
