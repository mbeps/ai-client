import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getScratchpadFilesAction } from "@/actions/subagents/get-scratchpad";
import { useChatArtifactPanel } from "@/components/chat/use-chat-artifact-panel";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";
import type { ToolCallState } from "@/types/tool/tool-call";

vi.mock("@/actions/subagents/get-scratchpad", () => ({
  getScratchpadFilesAction: vi.fn(),
}));

const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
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

  it("loads scratchpad files into tabs and refreshes the selected file in place", async () => {
    const file: ScratchpadFile = {
      id: "findings",
      filePath: "findings.md",
      content: "First draft",
      writtenByRole: "researcher",
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const otherFile = { ...file, id: "notes", filePath: "notes.md" };
    const updatedFile = { ...otherFile, content: "Updated notes", version: 2 };
    const getFiles = vi.mocked(getScratchpadFilesAction);
    getFiles
      .mockResolvedValueOnce({ ok: true, value: [file, otherFile] })
      .mockResolvedValueOnce({ ok: true, value: [file, updatedFile] });

    const save = vi.fn();
    const { result } = renderHook(() =>
      useChatArtifactPanel("chat-1", undefined, [], [], null, save),
    );

    await act(() => result.current.handleOpenScratchpadTab("streaming", "chat-1"));
    expect(getFiles).not.toHaveBeenCalled();

    await act(() => result.current.handleOpenScratchpadTab("message-1", "chat-1"));
    expect(getFiles).toHaveBeenCalledExactlyOnceWith("chat-1", "message-1");
    expect(result.current.openTabs).toMatchObject([
      { kind: "scratchpad", file },
      { kind: "scratchpad", file: otherFile },
    ]);
    const notesTabId = result.current.openTabs[1].id;
    act(() => result.current.handleSelectTab(notesTabId));

    await act(() =>
      result.current.handleRefreshScratchpadFile("notes", "message-1", "chat-1"),
    );
    expect(getFiles).toHaveBeenNthCalledWith(2, "chat-1", "message-1");
    expect(result.current.activeTab).toMatchObject({
      id: notesTabId,
      kind: "scratchpad",
      file: updatedFile,
    });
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

  it("keeps the selected index valid when the thread shrinks or the chat changes", () => {
    const first = createArtifactMessage("msg-1", "art-1", "First");
    const second = createArtifactMessage("msg-2", "art-2", "Second");
    const third = createArtifactMessage("msg-3", "art-3", "Third");
    const save = vi.fn();
    const { result, rerender } = renderHook(
      ({ chatId, thread }) =>
        useChatArtifactPanel(chatId, undefined, thread, [], null, save),
      { initialProps: { chatId: "chat-1", thread: [first, second, third] } },
    );
    expect(result.current.activeArtifact?.id).toBe("art-3");
    act(() => result.current.handleToggleArtifact(result.current.allArtifacts[0]));
    act(() => result.current.handleUpdateArtifact("A historical edit"));
    expect(save).not.toHaveBeenCalled();

    rerender({ chatId: "chat-1", thread: [first, second] });
    expect(result.current.activeArtifact?.id).toBe("art-1");
    act(() => result.current.handleToggleArtifact(result.current.allArtifacts[1]));
    rerender({ chatId: "chat-1", thread: [first] });
    expect(result.current.activeArtifact?.id).toBe("art-1");
    rerender({ chatId: "chat-1", thread: [] });
    expect(result.current.isArtifactOpen).toBe(false);
    expect(result.current.activeArtifact).toBeNull();

    rerender({ chatId: "chat-1", thread: [first] });
    rerender({ chatId: "chat-2", thread: [] });
    expect(result.current.isArtifactOpen).toBe(false);
    expect(result.current.artifactIndex).toBe(-1);
  });

  it("deduplicates replayed tool results and waits for closing Mermaid fences", () => {
    const persisted = createArtifactMessage("msg-1", "art-1", "First");
    const replay = createArtifactMessage("msg-2", "art-1", "Replay");
    const calls: ToolCallState[] = [
      {
        toolName: "manage_artifact",
        toolCallId: "tc-1",
        status: "complete",
        args: {},
        result: {
          artifact: { id: "art-1", type: "markdown", title: "Replay", content: "# First" },
        },
      },
    ];
    const save = vi.fn();
    const { result, rerender } = renderHook(
      ({ streamingContent }) =>
        useChatArtifactPanel("chat-1", undefined, [persisted, replay], calls, streamingContent, save),
      { initialProps: { streamingContent: "```mermaid\nflowchart TD" } },
    );
    expect(result.current.allArtifacts.map(({ title }) => title)).toEqual(["First"]);
    rerender({ streamingContent: "```mermaid\n# First\n```" });
    expect(result.current.allArtifacts.map(({ title }) => title)).toEqual(["First"]);
    rerender({ streamingContent: "```mermaid\n# First\n```\n```mermaid\nflowchart TD\n```" });
    expect(result.current.allArtifacts.map(({ title }) => title)).toEqual([
      "First",
      "Mermaid Diagram 2",
    ]);
  });

  it("preserves string-encoded tool results and skips unrelated results when saving", async () => {
    const artifact = { id: "art-1", type: "markdown", title: "Notes", content: "Original" };
    const otherResults = [
      { toolName: "lookup", result: "not JSON" },
      { toolName: "lookup", result: "42" },
      { toolName: "lookup", result: { status: "found" } },
      { toolName: "lookup", result: { id: "other", content: "Unchanged" } },
    ];
    const artifactResult = {
      toolName: "manage_artifact",
      toolCallId: "tc-artifact",
      result: JSON.stringify(artifact),
    };
    const msg = {
      ...createArtifactMessage("msg-1", artifact.id, artifact.title),
      metadata: JSON.stringify({ toolResults: [...otherResults, artifactResult] }),
    };
    const chat: Chat = {
      id: "chat-1",
      userId: "u-1",
      title: "Chat",
      createdAt: new Date(),
      updatedAt: new Date(),
      currentLeafId: msg.id,
      messages: { [msg.id]: msg },
    };
    mockToastError.mockClear();
    const save = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const { result } = renderHook(() =>
      useChatArtifactPanel(chat.id, chat, [msg], [], null, save),
    );
    expect(result.current.activeArtifact?.content).toBe("Original");
    await act(async () => result.current.handleUpdateArtifact("Edited"));
    expect(save).toHaveBeenCalledExactlyOnceWith(
      chat.id,
      msg.id,
      JSON.stringify({
        toolResults: [
          ...otherResults,
          { ...artifactResult, result: JSON.stringify({ ...artifact, content: "Edited" }) },
        ],
      }),
    );
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it.each([null, "{", "null", "{}", '{"toolResults":[]}'])(
    "does not overwrite a message when its saved metadata cannot be edited (%j)",
    (metadata) => {
      const msg = createArtifactMessage("msg-1", "art-1", "Notes");
      const chat: Chat = {
        id: "chat-1",
        userId: "u-1",
        title: "Chat",
        createdAt: new Date(),
        updatedAt: new Date(),
        currentLeafId: msg.id,
        messages: { [msg.id]: { ...msg, metadata } },
      };
      const save = vi.fn();
      const { result } = renderHook(() =>
        useChatArtifactPanel(chat.id, chat, [msg], [], null, save),
      );
      expect(result.current.activeArtifact?.id).toBe("art-1");
      act(() => result.current.handleUpdateArtifact("Edited"));
      expect(save).not.toHaveBeenCalled();
    },
  );

  it("finds an artifact from a stale preview when its ID has changed", () => {
    const msg = createArtifactMessage("msg-1", "art-1", "Notes");
    const { result } = renderHook(() =>
      useChatArtifactPanel("chat-1", undefined, [msg], [], null, vi.fn()),
    );
    const stalePreview = { ...result.current.allArtifacts[0], id: "stale-id" };
    act(() => result.current.handleToggleArtifact(stalePreview));
    expect(result.current.isArtifactOpen).toBe(false);
    act(() => result.current.handleReopen());
    expect(result.current.activeArtifact?.id).toBe("art-1");
    expect(result.current.isArtifactOpen).toBe(true);
  });

  it("matches a streaming artifact to a preview by its type, title, and content", () => {
    const { result } = renderHook(() =>
      useChatArtifactPanel(
        "chat-1",
        undefined,
        [],
        [],
        "```mermaid\nflowchart TD\n```",
        vi.fn(),
      ),
    );
    const preview = {
      ...result.current.allArtifacts[0],
      id: "preview-id",
      messageId: "optimistic-message",
    };
    act(() =>
      result.current.handleToggleArtifact({ ...preview, content: "Other diagram" }),
    );
    expect(result.current.isArtifactOpen).toBe(true);
    act(() => result.current.handleToggleArtifact(preview));
    expect(result.current.isArtifactOpen).toBe(false);
  });
});

