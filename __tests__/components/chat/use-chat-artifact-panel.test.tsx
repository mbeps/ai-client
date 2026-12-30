import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useChatArtifactPanel } from "@/components/chat/use-chat-artifact-panel";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";

const { mockToastError, mockToastInfo, loadScratchpad } = vi.hoisted(() => ({
  mockToastError: vi.fn(),
  mockToastInfo: vi.fn(),
  loadScratchpad: vi.fn(),
}));
vi.mock("@/actions/subagents/get-scratchpad", () => ({
  getScratchpadFilesAction: loadScratchpad,
}));
vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    info: mockToastInfo,
  },
}));

describe("useChatArtifactPanel", () => {
  const createArtifactMessage = (
    id: string,
    artifactId: string,
    title: string,
  ): Message => ({
    id,
    chatId: "chat-1",
    role: "assistant",
    content: "Content",
    parentId: null,
    childrenIds: [],
    createdAt: new Date(),
    metadata: JSON.stringify({
      toolResults: [
        {
          toolName: "manage_artifact",
          toolCallId: `tc-${artifactId}`,
          result: {
            artifact: {
              id: artifactId,
              type: "markdown",
              title,
              content: `# ${title}`,
            },
          },
        },
      ],
    }),
  });

  it("initializes with closed state when no artifacts are present", () => {
    const updateMessageMetadataDb = vi.fn();
    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        undefined,
        [],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    expect(result.current.isArtifactOpen).toBe(false);
    expect(result.current.artifactIndex).toBe(-1);
    expect(result.current.allArtifacts).toEqual([]);
    expect(result.current.activeArtifact).toBeNull();
  });

  it("automatically opens when artifacts appear in thread", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    expect(result.current.isArtifactOpen).toBe(true);
    expect(result.current.artifactIndex).toBe(0);
    expect(result.current.activeArtifact?.id).toBe("art-1");
  });

  it("toggles artifact open and closed", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    const artifact = result.current.allArtifacts[0];

    // Toggle closed
    act(() => {
      result.current.handleToggleArtifact(artifact);
    });
    expect(result.current.isArtifactOpen).toBe(false);

    // Toggle open
    act(() => {
      result.current.handleToggleArtifact(artifact);
    });
    expect(result.current.isArtifactOpen).toBe(true);
  });

  it("reopens canvas with last artifact via handleReopen", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    act(() => {
      result.current.setIsArtifactOpen(false);
      result.current.setArtifactIndex(-1);
    });
    expect(result.current.isArtifactOpen).toBe(false);

    act(() => {
      result.current.handleReopen();
    });
    expect(result.current.isArtifactOpen).toBe(true);
    expect(result.current.artifactIndex).toBe(0);
  });

  it("updates artifact content in message metadata via updateMessageMetadataDb", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    act(() => {
      result.current.handleUpdateArtifact("# Updated Content");
    });

    expect(updateMessageMetadataDb).toHaveBeenCalledTimes(1);
    expect(updateMessageMetadataDb).toHaveBeenCalledWith(
      "chat-1",
      "msg-1",
      expect.stringContaining("# Updated Content"),
    );
  });

  it("keeps allArtifacts reference stable when streamingContent changes without activeToolCalls", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const thread = [msg];
    const activeToolCalls: any[] = [];

    const { result, rerender } = renderHook(
      ({ streamingContent }: { streamingContent: string | null }) =>
        useChatArtifactPanel(
          "chat-1",
          chat,
          thread,
          activeToolCalls,
          streamingContent,
          updateMessageMetadataDb,
        ),
      { initialProps: { streamingContent: "Hello" } },
    );

    const firstArtifacts = result.current.allArtifacts;

    rerender({ streamingContent: "Hello world!" });

    expect(result.current.allArtifacts).toBe(firstArtifacts);
  });

  it("shows an error toast when updateMessageMetadataDb returns { ok: false }", async () => {
    mockToastError.mockClear();
    const updateMessageMetadataDb = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Metadata save failed" },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "" },
      });

    const msg = createArtifactMessage("msg-1", "art-1", "Doc 1");
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-1",
      messages: { "msg-1": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    await act(async () => {
      result.current.handleUpdateArtifact("# Updated 1");
    });
    expect(mockToastError).toHaveBeenCalledWith("Metadata save failed");

    await act(async () => {
      result.current.handleUpdateArtifact("# Updated 2");
    });
    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to save artifact changes",
    );
  });

  it("updates artifact metadata when toolResult omits artifact.id and uses toolCallId fallback", () => {
    const updateMessageMetadataDb = vi.fn();
    const msg: Message = {
      id: "msg-fallback",
      chatId: "chat-1",
      role: "assistant",
      content: "Content",
      parentId: null,
      childrenIds: [],
      createdAt: new Date(),
      metadata: JSON.stringify({
        toolResults: [
          {
            toolName: "manage_artifact",
            toolCallId: "tc-no-id",
            result: {
              artifact: {
                type: "markdown",
                title: "Fallback Doc",
                content: "# Initial",
              },
            },
          },
        ],
      }),
    };
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: "msg-fallback",
      messages: { "msg-fallback": msg },
    };

    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        chat,
        [msg],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    expect(result.current.activeArtifact?.id).toBe("tc-no-id-artifact");

    act(() => {
      result.current.handleUpdateArtifact("# Updated Fallback");
    });

    expect(updateMessageMetadataDb).toHaveBeenCalledWith(
      "chat-1",
      "msg-fallback",
      expect.stringContaining("# Updated Fallback"),
    );
  });

  it("preserves allArtifacts and handleToggleArtifact identity across streaming text deltas with activeToolCalls", () => {
    const updateMessageMetadataDb = vi.fn();
    const thread: Message[] = [];
    const activeToolCalls: any[] = [
      {
        toolCallId: "tc-stream-1",
        toolName: "manage_artifact",
        state: "done",
        args: { title: "Stream Doc", type: "markdown" },
        result: {
          artifact: {
            id: "art-stream-1",
            type: "markdown",
            title: "Stream Doc",
            content: "# Streamed",
          },
        },
      },
    ];

    const { result, rerender } = renderHook(
      ({ streamingContent }: { streamingContent: string | null }) =>
        useChatArtifactPanel(
          "chat-1",
          undefined,
          thread,
          activeToolCalls,
          streamingContent,
          updateMessageMetadataDb,
        ),
      { initialProps: { streamingContent: "Hello" } },
    );

    const initialArtifacts = result.current.allArtifacts;
    const initialToggle = result.current.handleToggleArtifact;
    expect(initialArtifacts).toHaveLength(1);

    rerender({ streamingContent: "Hello world! More tokens..." });

    expect(result.current.allArtifacts).toBe(initialArtifacts);
    expect(result.current.handleToggleArtifact).toBe(initialToggle);
  });

  it("extracts closed streaming Mermaid blocks even when activeToolCalls is empty and keeps ref stable on plain text", () => {
    const updateMessageMetadataDb = vi.fn();
    const thread: Message[] = [];
    const activeToolCalls: any[] = [];
    const mermaidContent = "Intro\n```mermaid\ngraph TD\nA-->B\n```\n";

    const { result, rerender } = renderHook(
      ({ streamingContent }: { streamingContent: string | null }) =>
        useChatArtifactPanel(
          "chat-1",
          undefined,
          thread,
          activeToolCalls,
          streamingContent,
          updateMessageMetadataDb,
        ),
      { initialProps: { streamingContent: mermaidContent } },
    );

    expect(result.current.allArtifacts).toHaveLength(1);
    expect(result.current.allArtifacts[0]).toMatchObject({
      type: "mermaid",
      content: "graph TD\nA-->B",
    });
    const firstArtifacts = result.current.allArtifacts;

    // Appending plain text after the closed mermaid fence preserves allArtifacts reference
    rerender({ streamingContent: `${mermaidContent}\nMore explanation text.` });
    expect(result.current.allArtifacts).toBe(firstArtifacts);

    // Clicking the streaming Mermaid artifact toggles it closed/open
    act(() => {
      result.current.handleToggleArtifact(result.current.allArtifacts[0]);
    });
    expect(result.current.isArtifactOpen).toBe(false);

    act(() => {
      result.current.handleToggleArtifact(result.current.allArtifacts[0]);
    });
    expect(result.current.isArtifactOpen).toBe(true);
  });

  it("ignores handleToggleArtifact when the target artifact is not found", () => {
    const updateMessageMetadataDb = vi.fn();
    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        undefined,
        [],
        [],
        null,
        updateMessageMetadataDb,
      ),
    );

    act(() => {
      result.current.handleToggleArtifact({
        id: "non-existent",
        type: "markdown",
        title: "Missing",
        content: "",
        messageId: "msg-missing",
      });
    });

    expect(result.current.isArtifactOpen).toBe(false);
    expect(result.current.artifactIndex).toBe(-1);
  });

  it("uses streamingMessageId for Mermaid IDs and reconciles stale open non-system tabs", () => {
    const mermaidContent = "```mermaid\ngraph TD;\nA-->B;\n```";
    const updateMessageMetadataDb = vi.fn();

    const { result, rerender } = renderHook(
      ({ thread, streamingContent, streamingMessageId }) =>
        useChatArtifactPanel(
          "chat-1",
          undefined,
          thread,
          [],
          streamingContent,
          updateMessageMetadataDb,
          streamingMessageId,
        ),
      {
        initialProps: {
          thread: [] as any[],
          streamingContent: mermaidContent as string | null,
          streamingMessageId: "asst-42" as string | null,
        },
      },
    );

    expect(result.current.allArtifacts[0]?.id).toBe("asst-42-mermaid-0");
    expect(result.current.activeTabId).toBe("asst-42-mermaid-0");

    // Replacing a streaming artifact ID with a persisted ID of the same list length keeps the tab open
    rerender({
      thread: [
        {
          id: "asst-42",
          role: "assistant",
          content: mermaidContent,
          parentId: null,
          createdAt: new Date(),
        },
      ],
      streamingContent: null,
      streamingMessageId: null,
    });
    expect(result.current.allArtifacts[0]?.id).toBe("asst-42-mermaid-0");
    expect(result.current.activeTabId).toBe("asst-42-mermaid-0");

    // Different persisted artifact ID replacing a stale streaming ID (same length: 1 -> 1) reconciles openTabIds
    rerender({
      thread: [
        {
          id: "asst-99",
          role: "assistant",
          content: mermaidContent,
          parentId: null,
          createdAt: new Date(),
        },
      ],
      streamingContent: null,
      streamingMessageId: null,
    });
    expect(result.current.allArtifacts[0]?.id).toBe("asst-99-mermaid-0");
    expect(result.current.activeTabId).toBe("asst-99-mermaid-0");
  });

  it("migrates ephemeral streaming-mermaid-0 tab to persisted artifact ID when another tab is open", () => {
    const mermaidContent = "```mermaid\ngraph TD\nA-->B\n```";
    const updateMessageMetadataDb = vi.fn();
    const otherMsg = createArtifactMessage("msg-0", "art-other", "Doc 0");

    const { result, rerender } = renderHook(
      ({ thread, streamingContent, streamingMessageId }) =>
        useChatArtifactPanel(
          "chat-1",
          undefined,
          thread,
          [],
          streamingContent,
          updateMessageMetadataDb,
          streamingMessageId,
        ),
      {
        initialProps: {
          thread: [otherMsg] as any[],
          streamingContent: null as string | null,
          streamingMessageId: null as string | null,
        },
      },
    );

    expect(result.current.openTabs.map((t) => t.id)).toEqual(["art-other"]);

    rerender({
      thread: [otherMsg],
      streamingContent: mermaidContent,
      streamingMessageId: null,
    });

    expect(result.current.openTabs.map((t) => t.id)).toEqual([
      "art-other",
      "streaming-mermaid-0",
    ]);
    expect(result.current.activeTabId).toBe("streaming-mermaid-0");

    rerender({
      thread: [
        otherMsg,
        {
          id: "asst-final",
          role: "assistant",
          content: mermaidContent,
          parentId: null,
          createdAt: new Date(),
        },
      ],
      streamingContent: null,
      streamingMessageId: null,
    });

    expect(result.current.openTabs.map((t) => t.id)).toEqual([
      "art-other",
      "asst-final-mermaid-0",
    ]);
    expect(result.current.activeTabId).toBe("asst-final-mermaid-0");
  });
});


describe("artifact panel tabs and scratchpad loading", () => {
  const file: ScratchpadFile = {
    id: "notes",
    filePath: "notes.md",
    content: "First draft",
    writtenByRole: "assistant",
    version: 1,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  function renderPanel() {
    loadScratchpad.mockReset();
    mockToastError.mockClear();
    mockToastInfo.mockClear();
    const persist = vi.fn();
    return renderHook(
      ({ chatId }) => useChatArtifactPanel(chatId, undefined, [], [], null, persist),
      { initialProps: { chatId: "chat-1" } },
    );
  }

  it("does not duplicate built-in tabs and selects the adjacent tab after closing", () => {
    const { result, rerender } = renderPanel();
    act(() => {
      result.current.handleOpenForksTab();
      result.current.handleOpenFilesTab();
      result.current.handleOpenNewTab();
      result.current.handleOpenForksTab();
      result.current.handleOpenFilesTab();
      result.current.handleOpenNewTab();
    });
    expect(result.current.openTabs.map((tab) => tab.kind)).toEqual(["forks", "files", "new"]);
    expect(result.current.activeTab?.kind).toBe("new");
    act(() => result.current.handleSelectTab("files"));
    act(() => result.current.handleCloseTab("unopened"));
    expect(result.current.activeTab?.kind).toBe("files");
    act(() => result.current.handleCloseTab("forks"));
    expect(result.current.activeTab?.kind).toBe("files");
    act(() => result.current.handleCloseTab("files"));
    expect(result.current.activeTab?.kind).toBe("new");
    act(() => result.current.handleCloseTab("new-tab"));
    expect(result.current.isArtifactOpen).toBe(false);
    act(() => {
      result.current.handleOpenSubagentTab("call-1");
      result.current.handleOpenSubagentTab("call-1", {
        messageId: "message-1", chatId: "worker-chat", label: "Reviewer",
      });
    });
    expect(result.current.openTabs).toEqual([{
      id: "subagent:call-1", kind: "subagent", toolCallId: "call-1",
      label: "Reviewer", messageId: "message-1", chatId: "worker-chat",
    }]);
    expect(result.current.activeSubagentToolCallId).toBe("call-1");
    rerender({ chatId: "chat-2" });
    expect(result.current.openTabs).toEqual([]);
    expect(result.current.activeSubagentToolCallId).toBeNull();
    expect(result.current.isArtifactOpen).toBe(false);
  });

  it("opens a selected worker file, deduplicates tabs, and refreshes its content", async () => {
    const { result } = renderPanel();
    const other = { ...file, id: "report", filePath: "report.md" };
    loadScratchpad.mockResolvedValue({ ok: true, value: [file, other] });
    await act(async () => result.current.handleOpenScratchpadTab("message-1", "worker-chat", "notes"));
    expect(loadScratchpad).toHaveBeenCalledWith("worker-chat", "message-1");
    expect(result.current.openTabs).toEqual([{
      id: "scratchpad:notes", kind: "scratchpad", file, messageId: "message-1", chatId: "worker-chat",
    }]);
    await act(async () => result.current.handleOpenScratchpadTab("message-1", "worker-chat"));
    expect(result.current.openTabs.map((tab) => tab.id)).toEqual(["scratchpad:notes", "scratchpad:report"]);

    const updated = { ...file, version: 2, content: "Edited draft" };
    loadScratchpad.mockResolvedValue({ ok: true, value: [updated, { ...other, id: "unopened" }] });
    await act(async () => result.current.handleRefreshScratchpadFile("notes", "message-1", "worker-chat"));
    expect(result.current.activeTab).toMatchObject({ kind: "scratchpad", file: updated });
    expect(result.current.openTabs).toHaveLength(2);
  });

  it("does not load a streaming message or open a nonexistent file", async () => {
    const { result } = renderPanel();
    await act(async () => {
      await result.current.handleOpenScratchpadTab("");
      await result.current.handleOpenScratchpadTab("streaming");
    });
    expect(loadScratchpad).not.toHaveBeenCalled();
    loadScratchpad.mockResolvedValue({ ok: true, value: [file] });
    await act(async () => result.current.handleOpenScratchpadTab("message-1", undefined, "missing"));
    expect(loadScratchpad).toHaveBeenCalledExactlyOnceWith("message-1");
    expect(mockToastInfo).toHaveBeenCalledWith("No scratchpad files recorded for this turn.");
    expect(result.current.openTabs).toEqual([]);
  });

  it.each([
    [{ message: "File access denied" }, "File access denied", "File access denied"],
    [{ message: "" }, "Failed to load scratchpad files", "Failed to refresh scratchpad file"],
  ])("reports failed open and refresh results (%j)", async (error, openText, refreshText) => {
    const { result } = renderPanel();
    loadScratchpad.mockResolvedValue({ ok: false, error: { code: "NOT_FOUND", ...error } });
    await act(async () => result.current.handleOpenScratchpadTab("message-1"));
    expect(mockToastError).toHaveBeenLastCalledWith(openText);
    await act(async () => result.current.handleRefreshScratchpadFile("notes", "message-1"));
    expect(mockToastError).toHaveBeenLastCalledWith(refreshText);
    expect(result.current.openTabs).toEqual([]);
  });

  it.each([
    [new Error("Connection lost"), "Connection lost", "Connection lost"],
    ["unexpected failure", "Failed to load scratchpad files", "Failed to refresh scratchpad file"],
  ])("reports thrown scratchpad request errors (%j)", async (error, openText, refreshText) => {
    const { result } = renderPanel();
    loadScratchpad.mockRejectedValue(error);
    await act(async () => result.current.handleOpenScratchpadTab("message-1"));
    expect(mockToastError).toHaveBeenLastCalledWith(openText);
    await act(async () => result.current.handleRefreshScratchpadFile("notes", "message-1"));
    expect(mockToastError).toHaveBeenLastCalledWith(refreshText);
  });

  it("discards an old chat's scratchpad response and refresh failure", async () => {
    const { result, rerender } = renderPanel();
    const opening = Promise.withResolvers<{ ok: true; value: ScratchpadFile[] }>();
    const refreshing = Promise.withResolvers<never>();
    loadScratchpad.mockReturnValueOnce(opening.promise).mockReturnValueOnce(refreshing.promise);
    const oldRequest = result.current.handleOpenScratchpadTab("message-1");
    const oldRefresh = result.current.handleRefreshScratchpadFile(file.id, "message-1");
    rerender({ chatId: "chat-2" });
    await act(async () => {
      opening.resolve({ ok: true, value: [file] });
      refreshing.reject(new Error("Old request failed"));
      await Promise.all([oldRequest, oldRefresh]);
    });
    expect(result.current.openTabs).toEqual([]);
    expect(result.current.isArtifactOpen).toBe(false);
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
