import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowBuilderChat } from "@/components/workflows/editor/workflow-builder-chat";
import * as parkedApprovalsHelper from "@/lib/chat/find-parked-pending-approvals";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";

const mockSetUrlChatId = vi.fn();
let mockUrlChatId: string | null = null;

vi.mock("nuqs", () => ({
  parseAsString: {
    withOptions: () => ({}),
  },
  useQueryState: (key: string) => {
    if (key === "chatId") {
      return [mockUrlChatId, mockSetUrlChatId];
    }
    return [null, vi.fn()];
  },
}));

const mockGetOrCreateWorkflowChat = vi.fn();
const mockCreateWorkflowChat = vi.fn();
const mockListWorkflowChats = vi.fn();
const mockGetChat = vi.fn();
const mockStreamResponse = vi.fn();
const mockStopGeneration = vi.fn();
const mockHandleApprove = vi.fn();
const mockHandleDeny = vi.fn();
const mockHandleDisableApprovals = vi.fn();
const mockUpsertChat = vi.fn();

let capturedOnDone:
  | ((
      content: string,
      toolResults?: Array<{
        toolName?: string;
        result?: unknown;
        status?: string;
      }>,
    ) => void)
  | undefined;
let mockPendingApprovals: unknown[] = [];
let mockStoreChatMessages: Record<string, unknown> = {};
let mockStoreChatCurrentLeafId: string | null = null;
let capturedMessageThreadProps: Record<string, unknown> | undefined;

vi.mock("@/actions/workflows/get-or-create-workflow-chat", () => ({
  getOrCreateWorkflowChat: (...args: unknown[]) =>
    mockGetOrCreateWorkflowChat(...args),
  createWorkflowChat: (...args: unknown[]) => mockCreateWorkflowChat(...args),
  listWorkflowChats: (...args: unknown[]) => mockListWorkflowChats(...args),
}));

vi.mock("@/actions/chats/get-chat", () => ({
  getChat: (...args: unknown[]) => mockGetChat(...args),
}));

vi.mock("@/hooks/chat/use-stream-response", () => ({
  useStreamResponse: (
    _chatId: string,
    options?: {
      onDone?: (
        content: string,
        toolResults?: Array<{
          toolName?: string;
          result?: unknown;
          status?: string;
        }>,
      ) => void;
    },
  ) => {
    capturedOnDone = options?.onDone;
    return {
      isLoading: false,
      streamingContent: "",
      streamingReasoning: "",
      isStreamingReasoning: false,
      activeToolCalls: [
        { toolCallId: "tc-1", toolName: "manage_workflow", status: "done" },
      ],
      assistantMessageId: null,
      pendingApprovals: mockPendingApprovals,
      approvalsDisabled: false,
      submitToolApprovals: mockHandleApprove,
      streamResponse: mockStreamResponse,
      stopStream: mockStopGeneration,
    };
  },
}));

const mockHandleApiError = vi.fn();
vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({
    handleApiError: mockHandleApiError,
  }),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: Object.assign(
    (selector: (s: { chats: Record<string, unknown> }) => unknown) =>
      selector({
        chats: new Proxy(
          {},
          {
            get: (_target, prop) =>
              typeof prop === "string"
                ? {
                    id: prop,
                    title: "Builder: Test",
                    messages: mockStoreChatMessages,
                    currentLeafId: mockStoreChatCurrentLeafId,
                  }
                : undefined,
          },
        ),
      }),
    {
      getState: () => ({
        upsertChat: (...args: unknown[]) => mockUpsertChat(...args),
      }),
    },
  ),
}));

vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: () => ({
    models: [
      { id: "uuid-1", modelId: "gpt-4o", capTools: true },
      { id: "uuid-2", modelId: "no-tools-slug", capTools: false },
    ],
  }),
}));

vi.mock("@/components/chat/message-thread", () => ({
  MessageThread: (props: Record<string, unknown> & { chat: { id: string } }) => {
    capturedMessageThreadProps = props;
    return (
      <div data-testid="message-thread" data-chat-id={props.chat.id} />
    );
  },
}));

vi.mock("@/components/chat/streaming-section", () => ({
  StreamingSection: () => <div data-testid="streaming-section" />,
}));

vi.mock("@/components/chat/tool-approval-dialog", () => ({
  ToolApprovalDialog: ({
    pendingApprovals,
  }: {
    pendingApprovals: unknown[];
  }) =>
    pendingApprovals.length > 0 ? (
      <div data-testid="tool-approval-dialog" />
    ) : null,
}));

let capturedOnSendResult: unknown;
const capturedOnSelectionsChangeRefs: unknown[] = [];

vi.mock("@/components/chat/chat-input", () => ({
  ChatInput: ({
    minimalMode,
    initialModelId,
    onSend,
    onSelectionsChange,
  }: {
    minimalMode?: boolean;
    initialModelId?: string;
    onSelectionsChange?: (selections: { modelId: string }) => void;
    onSend: (
      content: string,
      attachments: unknown[],
      model: string,
      selectedServerIds: string[],
      selectedTools: string[],
    ) => Promise<unknown> | unknown;
  }) => {
    capturedOnSelectionsChangeRefs.push(onSelectionsChange);
    return (
      <div
        data-testid="chat-input"
        data-minimal={String(Boolean(minimalMode))}
        data-initial-model={initialModelId ?? ""}
      >
        <button
          type="button"
          onClick={async () => {
            capturedOnSendResult = await onSend(
              "Add a filter node",
              [],
              "gpt-4o",
              [],
              [],
            );
          }}
        >
          Send Mock
        </button>
        <button
          type="button"
          onClick={() => onSelectionsChange?.({ modelId: "no-tools-slug" })}
        >
          Select Non-Tool Model
        </button>
        <button
          type="button"
          onClick={() => onSelectionsChange?.({ modelId: "" })}
        >
          Emit Empty Model
        </button>
      </div>
    );
  },
}));

describe("WorkflowBuilderChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUrlChatId = null;
    capturedOnSelectionsChangeRefs.length = 0;
    useWorkflowEditorStore.getState().reset();
    capturedOnDone = undefined;
    mockPendingApprovals = [];
    mockStoreChatMessages = {};
    mockStoreChatCurrentLeafId = null;
    capturedMessageThreadProps = undefined;
    mockGetOrCreateWorkflowChat.mockResolvedValue({
      ok: true,
      value: { id: "chat-wf-1", title: "Builder: Test", workflowId: "wf-1" },
    });
    mockCreateWorkflowChat.mockResolvedValue({
      ok: true,
      value: { id: "chat-wf-2", title: "Builder: Test", workflowId: "wf-1" },
    });
    mockListWorkflowChats.mockResolvedValue({
      ok: true,
      value: [
        {
          id: "chat-wf-1",
          title: "Builder: Current",
          workflowId: "wf-1",
          updatedAt: new Date("2026-11-26T10:00:00Z"),
        },
        {
          id: "chat-wf-old",
          title: "Builder: Earlier Iteration",
          workflowId: "wf-1",
          updatedAt: new Date("2026-11-25T10:00:00Z"),
        },
      ],
    });
    mockGetChat.mockResolvedValue({
      ok: true,
      value: {
        id: "chat-wf-1",
        workflowId: "wf-1",
        title: "Builder: Test",
        messages: [],
        attachments: [],
        currentLeafId: null,
      },
    });
  });

  it("renders Create Draft CTA when isNew is true and blocks repeated clicks while pending", async () => {
    let resolveDraft!: () => void;
    const onCreateDraft = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDraft = resolve;
        }),
    );
    render(
      <WorkflowBuilderChat
        workflowId="new"
        isNew={true}
        onCreateDraft={onCreateDraft}
      />,
    );

    const cta = screen.getByRole("button", {
      name: /create draft & start ai builder/i,
    });
    fireEvent.click(cta);
    expect(onCreateDraft).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: /creating draft/i }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /creating draft/i }));
    expect(onCreateDraft).toHaveBeenCalledTimes(1);

    resolveDraft();
    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /create draft & start ai builder/i,
        }),
      ).not.toBeDisabled();
    });
  });

  it("loads workflow chat and renders ChatInput with full toolbar", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await waitFor(() => {
      expect(mockGetOrCreateWorkflowChat).toHaveBeenCalledWith("wf-1");
    });

    const input = await screen.findByTestId("chat-input");
    expect(input.getAttribute("data-minimal")).toBe("false");
    expect(screen.getByTestId("message-thread")).toHaveAttribute(
      "data-chat-id",
      "chat-wf-1",
    );
  });

  it("runs onBeforeSend before dispatching streamResponse and aborts if false", async () => {
    const onBeforeSend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    render(
      <WorkflowBuilderChat
        workflowId="wf-1"
        isNew={false}
        onBeforeSend={onBeforeSend}
      />,
    );

    const sendBtn = await screen.findByRole("button", { name: "Send Mock" });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(onBeforeSend).toHaveBeenCalledTimes(1);
    });
    expect(mockStreamResponse).not.toHaveBeenCalled();

    fireEvent.click(sendBtn);
    await waitFor(() => {
      expect(mockStreamResponse).toHaveBeenCalledTimes(1);
    });
  });

  it("calls onWorkflowMutated only when onDone reports a successful manage_workflow tool result", async () => {
    const onWorkflowMutated = vi.fn();
    render(
      <WorkflowBuilderChat
        workflowId="wf-1"
        isNew={false}
        onWorkflowMutated={onWorkflowMutated}
      />,
    );

    await screen.findByTestId("chat-input");
    capturedOnDone?.("Done");
    capturedOnDone?.("Done", [
      { toolName: "manage_workflow", status: "complete", result: { error: "Failed" } },
    ]);
    capturedOnDone?.("Done", [
      { toolName: "other_tool", status: "complete", result: { ok: true } },
    ]);
    expect(onWorkflowMutated).not.toHaveBeenCalled();

    capturedOnDone?.("Done", [
      { toolName: "manage_workflow", status: "complete", result: { ok: true } },
    ]);
    expect(onWorkflowMutated).toHaveBeenCalledTimes(1);
  });

  it("recovers parked pending approvals from persisted thread metadata on reload", async () => {
    const parkedSpy = vi.spyOn(
      parkedApprovalsHelper,
      "findParkedPendingApprovals",
    );
    mockStoreChatMessages = {
      "u-1": {
        id: "u-1",
        role: "user",
        content: "Add node",
        parentId: null,
        childrenIds: ["a-1"],
      },
      "a-1": {
        id: "a-1",
        role: "assistant",
        content: "",
        parentId: "u-1",
        childrenIds: [],
        metadata: JSON.stringify({
          pendingApprovals: [
            {
              approvalId: "app-reloaded",
              toolCallId: "tc-reloaded",
              toolName: "manage_workflow",
              args: {},
              signature: "sig-1",
            },
          ],
        }),
      },
    };
    mockStoreChatCurrentLeafId = "a-1";

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    expect(parkedSpy).toHaveBeenCalled();
    expect(screen.getByTestId("tool-approval-dialog")).toBeInTheDocument();
  });

  it("omits no-op edit/delete/regenerate/branch callbacks from MessageThread", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    expect(capturedMessageThreadProps?.onEdit).toBeUndefined();
    expect(capturedMessageThreadProps?.onDelete).toBeUndefined();
    expect(capturedMessageThreadProps?.onRegenerate).toBeUndefined();
    expect(capturedMessageThreadProps?.onNavigateBranch).toBeUndefined();
  });

  it("creates a new workflow chat when New chat is clicked", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    fireEvent.click(screen.getByRole("button", { name: /new chat/i }));

    await waitFor(() => {
      expect(mockCreateWorkflowChat).toHaveBeenCalledWith("wf-1");
    });
    await waitFor(() => {
      expect(screen.getByTestId("message-thread")).toHaveAttribute(
        "data-chat-id",
        "chat-wf-2",
      );
    });
  });

  it("opens searchable History CommandDialog and switches to selected chat", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    fireEvent.click(screen.getByRole("button", { name: /history/i }));

    await waitFor(() => {
      expect(mockListWorkflowChats).toHaveBeenCalledWith("wf-1");
    });

    const searchInput = await screen.findByPlaceholderText(
      "Search workflow chats...",
    );
    expect(screen.getByText("Builder: Current")).toBeInTheDocument();
    expect(screen.getByText("Builder: Earlier Iteration")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Earlier" } });
    expect(screen.queryByText("Builder: Current")).not.toBeInTheDocument();
    const earlierItem = screen.getByText("Builder: Earlier Iteration");
    fireEvent.click(earlierItem);

    await waitFor(() => {
      expect(mockGetChat).toHaveBeenCalledWith("chat-wf-old");
    });
    await waitFor(() => {
      expect(screen.getByTestId("message-thread")).toHaveAttribute(
        "data-chat-id",
        "chat-wf-old",
      );
    });
  });

  it("renders ToolApprovalDialog when pendingApprovals is non-empty", async () => {
    mockPendingApprovals = [{ approvalId: "app-1", toolName: "manage_workflow" }];
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    expect(screen.getByTestId("tool-approval-dialog")).toBeInTheDocument();
  });

  it("shows non-tool-model banner when model is matched by modelId", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await screen.findByTestId("chat-input");
    fireEvent.click(screen.getByRole("button", { name: /select non-tool model/i }));

    expect(
      screen.getByText(/Selected model does not support tool calling/i),
    ).toBeInTheDocument();
  });

  it("returns false from handleSend when onBeforeSend returns false or streamResponse returns false", async () => {
    const onBeforeSend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mockStreamResponse.mockResolvedValueOnce(false);

    render(
      <WorkflowBuilderChat
        workflowId="wf-1"
        isNew={false}
        onBeforeSend={onBeforeSend}
      />,
    );

    await screen.findByTestId("chat-input");
    fireEvent.click(screen.getByRole("button", { name: /send mock/i }));
    await waitFor(() => expect(onBeforeSend).toHaveBeenCalledTimes(1));
    expect(capturedOnSendResult).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /send mock/i }));
    await waitFor(() => expect(mockStreamResponse).toHaveBeenCalledTimes(1));
    expect(capturedOnSendResult).toBe(false);
  });

  it("discards loadChatSession response if hydration epoch changes mid-flight", async () => {
    const { clearHydrationState } = await import(
      "@/lib/store/hydrated-resources"
    );
    mockGetChat.mockImplementationOnce(async () => {
      clearHydrationState();
      return { ok: true, value: { id: "chat-wf-stale", messages: [] } };
    });

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);
    await screen.findByTestId("chat-input");
    await waitFor(() => {
      expect(mockUpsertChat).not.toHaveBeenCalled();
    });
  });

  it("loads the chat from URL chatId param when it belongs to the active workflow", async () => {
    mockUrlChatId = "chat-wf-old";
    mockGetChat.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "chat-wf-old",
        workflowId: "wf-1",
        title: "Builder: Earlier Iteration",
        messages: [],
        attachments: [],
        currentLeafId: null,
      },
    });

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await waitFor(() => {
      expect(mockGetChat).toHaveBeenCalledWith("chat-wf-old");
    });
    expect(mockGetOrCreateWorkflowChat).not.toHaveBeenCalled();
    expect(await screen.findByTestId("message-thread")).toHaveAttribute(
      "data-chat-id",
      "chat-wf-old",
    );
    expect(mockUpsertChat).toHaveBeenCalledTimes(1);
  });

  it("falls back to getOrCreateWorkflowChat and updates URL when URL chatId belongs to another workflow", async () => {
    mockUrlChatId = "chat-other-wf";
    mockGetChat.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "chat-other-wf",
        workflowId: "wf-other",
        title: "Builder: Foreign",
        messages: [],
        attachments: [],
        currentLeafId: null,
      },
    });

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await waitFor(() => {
      expect(mockGetChat).toHaveBeenCalledWith("chat-other-wf");
      expect(mockGetOrCreateWorkflowChat).toHaveBeenCalledWith("wf-1");
    });
    expect(mockSetUrlChatId).toHaveBeenCalledWith("chat-wf-1");
    expect(await screen.findByTestId("message-thread")).toHaveAttribute(
      "data-chat-id",
      "chat-wf-1",
    );
  });

  it("falls back to getOrCreateWorkflowChat when URL chatId lookup fails", async () => {
    mockUrlChatId = "chat-missing";
    mockGetChat.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);

    await waitFor(() => {
      expect(mockGetChat).toHaveBeenCalledWith("chat-missing");
      expect(mockGetOrCreateWorkflowChat).toHaveBeenCalledWith("wf-1");
    });
    expect(mockSetUrlChatId).toHaveBeenCalledWith("chat-wf-1");
  });

  it("syncs URL chatId on initial load, New chat, and History selection", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);
    await screen.findByTestId("chat-input");
    expect(mockSetUrlChatId).toHaveBeenCalledWith("chat-wf-1");

    fireEvent.click(screen.getByRole("button", { name: /new chat/i }));
    await waitFor(() => {
      expect(mockSetUrlChatId).toHaveBeenCalledWith("chat-wf-2");
    });

    fireEvent.click(screen.getByRole("button", { name: /history/i }));
    fireEvent.click(await screen.findByText("Builder: Earlier Iteration"));
    await waitFor(() => {
      expect(mockSetUrlChatId).toHaveBeenCalledWith("chat-wf-old");
    });
  });

  it("persists selected model per chatId in store across unmount/remount and ignores empty modelId", async () => {
    const { unmount } = render(
      <WorkflowBuilderChat workflowId="wf-1" isNew={false} />,
    );
    await screen.findByTestId("chat-input");

    fireEvent.click(
      screen.getByRole("button", { name: /select non-tool model/i }),
    );
    expect(
      useWorkflowEditorStore.getState().builderModelByChatId["chat-wf-1"],
    ).toBe("no-tools-slug");

    // Pre-hydration empty emission must not clobber explicit selection.
    fireEvent.click(screen.getByRole("button", { name: /emit empty model/i }));
    expect(
      useWorkflowEditorStore.getState().builderModelByChatId["chat-wf-1"],
    ).toBe("no-tools-slug");

    unmount();

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);
    const remountedInput = await screen.findByTestId("chat-input");
    expect(remountedInput).toHaveAttribute(
      "data-initial-model",
      "no-tools-slug",
    );
    expect(
      screen.getByText(/Selected model does not support tool calling/i),
    ).toBeInTheDocument();
  });

  it("discards URL chatId getChat response if hydration epoch changes mid-flight", async () => {
    const { clearHydrationState } = await import(
      "@/lib/store/hydrated-resources"
    );
    mockUrlChatId = "chat-wf-old";
    mockGetChat.mockImplementationOnce(async () => {
      clearHydrationState();
      return {
        ok: true,
        value: {
          id: "chat-wf-old",
          workflowId: "wf-1",
          messages: [],
          attachments: [],
        },
      };
    });

    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);
    await screen.findByTestId("chat-input");
    expect(mockUpsertChat).not.toHaveBeenCalled();
  });

  it("ignores URL chatId getChat response when unmounted before it resolves", async () => {
    let resolveChat!: (value: unknown) => void;
    mockUrlChatId = "chat-wf-old";
    mockGetChat.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveChat = resolve;
        }),
    );

    const { unmount } = render(
      <WorkflowBuilderChat workflowId="wf-1" isNew={false} />,
    );
    expect(mockGetChat).toHaveBeenCalledWith("chat-wf-old");
    unmount();

    resolveChat({
      ok: true,
      value: {
        id: "chat-wf-old",
        workflowId: "wf-1",
        messages: [],
        attachments: [],
      },
    });
    await Promise.resolve();
    expect(mockUpsertChat).not.toHaveBeenCalled();
  });

  it("keeps onSelectionsChange stable across model selection updates to prevent React #185 loops", async () => {
    render(<WorkflowBuilderChat workflowId="wf-1" isNew={false} />);
    await screen.findByTestId("chat-input");
    const initialRef = capturedOnSelectionsChangeRefs.at(-1);

    fireEvent.click(
      screen.getByRole("button", { name: /select non-tool model/i }),
    );
    expect(capturedOnSelectionsChangeRefs.at(-1)).toBe(initialRef);
  });
});
