import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageBubble } from "@/components/chat/message-bubble";
import { MessageThread } from "@/components/chat/message-thread";
import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";

const mockBubble = vi.hoisted(() => vi.fn());
const useSession = vi.hoisted(() => vi.fn());
const useUserModels = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({ knowledgebases: [] }),
}));
vi.mock("@/hooks/use-user-models", () => ({ useUserModels }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { useSession } }));
vi.mock("@/components/chat/message-bubble", () => ({
  MessageBubble: (props: ComponentProps<typeof MessageBubble>) => {
    mockBubble(props);
    const alternate = props.siblings.find(({ id }) => id !== props.message.id);
    return (
      <div>
        {props.message.content}
        {alternate && props.onNavigateBranch && (
          <button onClick={() => props.onNavigateBranch?.(alternate.id)}>
            Switch {props.message.id} branch
          </button>
        )}
      </div>
    );
  },
}));

function message(
  id: string,
  parentId: string | null,
  childrenIds: string[] = [],
): Message {
  return {
    id,
    parentId,
    childrenIds,
    content: id,
    role: parentId ? "assistant" : "user",
    chatId: "chat",
    createdAt: new Date(),
    metadata: null,
  };
}

const root = message("root", null, ["answer", "deleted-child", "alternative"]);
const alternateRoot = message("alternate-root", null);
const answer = message("answer", "root");
const alternative = message("alternative", "root");
const orphan = message("orphan", "deleted-parent");
const thread = [root, answer];
const chat: Chat = {
  id: "chat",
  userId: "user",
  title: "Chat",
  agentId: "agent",
  currentLeafId: answer.id,
  messages: {
    root,
    answer,
    alternative,
    orphan,
    [alternateRoot.id]: alternateRoot,
  },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Message thread navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSession.mockReturnValue({ data: null });
    useUserModels.mockReturnValue({ models: [], isLoading: false });
  });

  it("shows an empty conversation without rendering message bubbles", () => {
    render(<MessageThread thread={[]} chat={chat} />);
    expect(
      screen.getByRole("heading", { name: "How can I help you today?" }),
    ).toBeInTheDocument();
    expect(mockBubble).not.toHaveBeenCalled();
  });

  it("skips missing siblings and navigates both root and reply branches", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    useSession.mockReturnValue({
      data: { user: { name: "Pat", image: "/avatar.png" } },
    });
    useUserModels.mockReturnValue({
      models: [{ modelId: "one" }],
      isLoading: false,
    });
    render(
      <MessageThread thread={thread} chat={chat} onNavigateBranch={navigate} />,
    );
    expect(mockBubble).toHaveBeenCalledWith(
      expect.objectContaining({
        message: root,
        siblings: [root, alternateRoot],
        parentMessage: null,
        isLatest: false,
      }),
    );
    expect(mockBubble).toHaveBeenCalledWith(
      expect.objectContaining({
        message: answer,
        siblings: [answer, alternative],
        currentSiblingIndex: 0,
        parentMessage: root,
        isLatest: true,
        assistantId: "agent",
        userName: "Pat",
        userImage: "/avatar.png",
        hasNoModels: false,
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Switch root branch" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Switch answer branch" }),
    );
    expect(navigate.mock.calls).toEqual([["alternate-root"], ["alternative"]]);
  });

  it.each([true, false])(
    "keeps an orphan visible without offering navigation (loading=%s)",
    (isLoading) => {
      useUserModels.mockReturnValue({ models: [], isLoading });
      render(<MessageThread thread={[orphan]} chat={chat} />);
      expect(screen.getByText("orphan")).toBeInTheDocument();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(mockBubble).toHaveBeenCalledWith(
        expect.objectContaining({
          parentMessage: null,
          currentSiblingIndex: -1,
          hasNoModels: !isLoading,
          isModelsLoading: isLoading,
        }),
      );
    },
  );
});
