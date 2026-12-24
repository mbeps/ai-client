import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { Chat } from "@/types/chat/chat";
import type { ChatForkNode } from "@/types/chat/chat-fork";

const { mockPush, mockGetChatForks, mockDuplicateChatDb, mockToast } =
  vi.hoisted(() => ({
    mockPush: vi.fn(),
    mockGetChatForks: vi.fn(),
    mockDuplicateChatDb: vi.fn(),
    mockToast: { success: vi.fn(), error: vi.fn() },
  }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));
vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("@/actions/chats/get-chat-forks", () => ({
  getChatForks: mockGetChatForks,
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: { duplicateChatDb: typeof mockDuplicateChatDb }) => unknown) =>
    selector({ duplicateChatDb: mockDuplicateChatDb }),
}));

import { ChatForksDialog } from "@/components/chat/chat-forks-dialog";

const BASE_CHAT: Chat = {
  id: "chat-1",
  title: "canvas test",
  currentLeafId: null,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  forkGroupId: "grp-1",
  messages: {},
};

const FORK_NODES: ChatForkNode[] = [
  {
    id: "chat-1",
    title: "canvas test",
    projectId: null,
    agentId: null,
    forkedFromChatId: null,
    forkedFromMessageId: null,
    forkGroupId: "grp-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
  {
    id: "chat-2",
    title: "canvas test (Fork)",
    projectId: null,
    agentId: null,
    forkedFromChatId: "chat-1",
    forkedFromMessageId: "msg-1",
    forkGroupId: "grp-1",
    createdAt: new Date("2026-01-01T01:00:00Z"),
    updatedAt: new Date("2026-01-01T01:00:00Z"),
  },
];

describe("ChatForksDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders nothing when chat is null", () => {
    render(<ChatForksDialog chat={null} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("loads and renders the fork tree for the selected chat", async () => {
    mockGetChatForks.mockResolvedValue(ok(FORK_NODES));
    render(<ChatForksDialog chat={BASE_CHAT} onClose={vi.fn()} />);

    expect(await screen.findByText("canvas test (Fork)")).toBeInTheDocument();
    expect(screen.getByText("canvas test (Fork)").closest("a")).toHaveAttribute(
      "href",
      "/chats/chat-2",
    );
  });

  it("duplicates the chat, closes dialog, and navigates on success", async () => {
    const onClose = vi.fn();
    mockGetChatForks.mockResolvedValue(ok(FORK_NODES));
    mockDuplicateChatDb.mockResolvedValue(
      ok({ id: "copy-1", projectId: null, agentId: null }),
    );

    render(<ChatForksDialog chat={BASE_CHAT} onClose={onClose} />);
    await screen.findByText("canvas test (Fork)");

    fireEvent.click(screen.getByRole("button", { name: /^duplicate$/i }));
    await waitFor(() => expect(mockDuplicateChatDb).toHaveBeenCalledWith("chat-1"));
    expect(mockToast.success).toHaveBeenCalledWith("Chat duplicated");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/chats/copy-1");
  });

  it("shows error toast when duplication fails", async () => {
    mockGetChatForks.mockResolvedValue(ok(FORK_NODES));
    mockDuplicateChatDb.mockResolvedValue(
      fail({ code: ERROR_CODE.INTERNAL, message: "Duplicate failed" }),
    );

    render(<ChatForksDialog chat={BASE_CHAT} onClose={vi.fn()} />);
    await screen.findByText("canvas test (Fork)");

    fireEvent.click(screen.getByRole("button", { name: /^duplicate$/i }));
    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith("Duplicate failed"),
    );
  });
});
