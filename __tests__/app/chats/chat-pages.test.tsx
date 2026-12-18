import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getChat } from "@/actions/chats/get-chat";
import { listChats } from "@/actions/chats/list-chats";
import ChatPage from "@/app/(main)/chats/[id]/page";
import ChatsPage from "@/app/(main)/chats/page";
import { ERROR_CODE } from "@/lib/error/error-code";
import type { Chat } from "@/types/chat/chat";
import type { ChatWithMessages } from "@/types/chat/chat-with-messages";

const NotFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("Next.js not found");
  }),
);
vi.mock("next/navigation", () => ({
  notFound: NotFound,
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/actions/chats/get-chat", () => ({ getChat: vi.fn() }));
vi.mock("@/actions/chats/list-chats", () => ({ listChats: vi.fn() }));
vi.mock("@/components/chat/chat-page-client", () => ({
  ChatPageClient: ({ initialChat }: { initialChat: Chat }) => (
    <div>{initialChat.title}</div>
  ),
}));
vi.mock("@/app/(main)/chats/_components/chats-client", () => ({
  ChatsClient: ({ initialChats }: { initialChats: Chat[] }) => (
    <ul aria-label="Chats">
      {initialChats.map((Entry) => (
        <li key={Entry.id}>{Entry.title}</li>
      ))}
    </ul>
  ),
}));

const DateValue = new Date("2026-11-20T10:00:00Z");

beforeEach(() => vi.clearAllMocks());

describe("Chat list route", () => {
  it("includes workflow chats and maps both scoped and unscoped records before hydration", async () => {
    const BaseRow = {
      userId: "user-1",
      createdAt: DateValue,
      updatedAt: DateValue,
    };
    const Scoped = {
      id: "scoped",
      title: "Workflow chat",
      projectId: "project",
      agentId: "agent",
      workflowId: "workflow",
      knowledgebaseId: "knowledgebase",
      currentLeafId: "message",
    };
    vi.mocked(listChats).mockResolvedValueOnce({
      ok: true,
      value: [
        { ...BaseRow, ...Scoped },
        {
          ...BaseRow,
          id: "standalone",
          title: "Standalone chat",
          projectId: null,
          agentId: null,
          workflowId: null,
          knowledgebaseId: null,
          currentLeafId: null,
        },
      ],
    });
    const Page = await ChatsPage();
    render(Page);
    expect(listChats).toHaveBeenCalledWith({ includeWorkflowChats: true });
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(Page.props.initialChats).toEqual([
      { ...Scoped, createdAt: DateValue, updatedAt: DateValue, messages: {} },
      {
        id: "standalone",
        title: "Standalone chat",
        projectId: undefined,
        agentId: undefined,
        workflowId: undefined,
        knowledgebaseId: null,
        currentLeafId: null,
        createdAt: DateValue,
        updatedAt: DateValue,
        messages: {},
      },
    ]);
  });

  it("passes an empty list to the client when chats cannot be loaded", async () => {
    vi.mocked(listChats).mockResolvedValueOnce({
      ok: false,
      error: {
        code: ERROR_CODE.INTERNAL,
        ref: "test-error",
        message: "Unavailable",
      },
    });
    render(await ChatsPage());
    expect(screen.getByRole("list", { name: "Chats" })).toBeEmptyDOMElement();
  });
});

describe("Chat detail route", () => {
  const Props = { params: Promise.resolve({ id: "chat-1" }) };

  it("hydrates the client with the message tree for the requested chat", async () => {
    const RowData: ChatWithMessages = {
      id: "chat-1",
      title: "Hydrated chat",
      userId: "user-1",
      projectId: null,
      agentId: null,
      workflowId: null,
      knowledgebaseId: null,
      currentLeafId: null,
      createdAt: DateValue,
      updatedAt: DateValue,
      messages: [],
      attachments: [],
    };
    vi.mocked(getChat).mockResolvedValueOnce({ ok: true, value: RowData });

    render(await ChatPage(Props));
    expect(getChat).toHaveBeenCalledWith("chat-1");
    expect(screen.getByText("Hydrated chat")).toBeVisible();
  });

  it.each([ERROR_CODE.NOT_FOUND, ERROR_CODE.INVALID_INPUT])(
    "returns not found for an inaccessible or invalid chat (%s)",
    async (Code) => {
      vi.mocked(getChat).mockResolvedValueOnce({
        ok: false,
        error:
          Code === ERROR_CODE.INVALID_INPUT
            ? { code: Code, message: "Invalid chat", issues: [] }
            : { code: Code, message: "Chat not found" },
      });
      await expect(ChatPage(Props)).rejects.toThrow("Next.js not found");
      expect(NotFound).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["Database unavailable", "Database unavailable"],
    ["", "Failed to load chat"],
  ])(
    "surfaces other loading failures to the error boundary (%s)",
    async (Message, Expected) => {
      vi.mocked(getChat).mockResolvedValueOnce({
        ok: false,
        error: {
          code: ERROR_CODE.INTERNAL,
          ref: "test-error",
          message: Message,
        },
      });
      await expect(ChatPage(Props)).rejects.toThrow(Expected);
      expect(NotFound).not.toHaveBeenCalled();
    },
  );
});
