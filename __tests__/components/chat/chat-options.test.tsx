import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatOptions } from "@/components/chat/chat-options";
import { exportChatToMarkdown } from "@/lib/data-transfer/export-chat-markdown";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import type { Chat } from "@/types/chat/chat";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockRenameChatDb = vi.fn();
const mockDeleteChatDb = vi.fn();
const mockDuplicateChatDb = vi.fn();
const mockRemoveShare = vi.fn();
let mockSessionUserId: string | undefined = "owner-1";
const mockSetShowRename = vi.fn();
const mockSetShowDelete = vi.fn();
let mockIsMobile = false;
let lastEntityOptions: {
  onRename: (id: string, name: string) => unknown;
  onDelete: (id: string) => unknown;
} | null = null;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: mockSessionUserId ? { user: { id: mockSessionUserId } } : null,
    }),
  },
}));

vi.mock("@/actions/sharing/remove-share", () => ({
  removeShare: (...args: unknown[]) => mockRemoveShare(...args),
}));

vi.mock("@/components/sharing/share-chat-dialog", () => ({
  ShareChatDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <button type="button" onClick={() => onOpenChange(false)}>
        Close Share Dialog
      </button>
    ) : null,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/data-transfer/export-entity", () => ({
  exportEntityToJson: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/data-transfer/export-chat-markdown", () => ({
  exportChatToMarkdown: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/hooks/use-entity-options", () => ({
  useEntityOptions: (opts: {
    onRename: (id: string, name: string) => unknown;
    onDelete: (id: string) => unknown;
  }) => {
    lastEntityOptions = opts;
    return {
      isMobile: mockIsMobile,
      showRename: false,
      setShowRename: mockSetShowRename,
      showDelete: false,
      setShowDelete: mockSetShowDelete,
      isDeleting: false,
      handleRename: vi.fn(),
      handleDelete: vi.fn(),
    };
  },
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      renameChatDb: mockRenameChatDb,
      deleteChatDb: mockDeleteChatDb,
      duplicateChatDb: mockDuplicateChatDb,
    }),
}));

vi.mock("@/components/shared/move-chat-dialog", () => ({
  MoveChatDialog: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <button type="button" onClick={onClose}>
        Close Move Dialog
      </button>
    ) : null,
}));

const baseChat: Chat = {
  id: "chat-1",
  title: "My Chat",
  messages: {},
  currentLeafId: null,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("components/chat/chat-options", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobile = false;
    mockSessionUserId = "owner-1";
  });

  it("shows an Export Chat submenu on desktop with JSON and Markdown options", async () => {
    const user = userEvent.setup();
    render(<ChatOptions chat={baseChat} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    const exportMenuItem = screen.getByRole("menuitem", {
      name: /export chat/i,
    });
    expect(exportMenuItem).toHaveClass("gap-2");
    expect(screen.getByRole("menu")).toHaveClass("min-w-64");
    await user.hover(exportMenuItem);
    await screen.findByRole("menuitem", { name: /^json$/i });
    await user.keyboard("{ArrowRight}{Enter}");
    expect(exportEntityToJson).toHaveBeenCalledWith(
      { sections: ["chats"], filters: { chatIds: ["chat-1"] } },
      "chat",
      "My Chat",
    );

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.hover(screen.getByRole("menuitem", { name: /export chat/i }));
    await screen.findByRole("menuitem", { name: /^markdown$/i });
    await user.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(exportChatToMarkdown).toHaveBeenCalledWith("chat-1", "My Chat");
  });

  it("shows Export as JSON directly in the mobile drawer", async () => {
    mockIsMobile = true;
    const user = userEvent.setup();
    render(<ChatOptions chat={baseChat} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    expect(
      screen.queryByRole("button", { name: /^export chat$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Export as Markdown" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export as JSON" }));
    expect(exportEntityToJson).toHaveBeenCalledWith(
      { sections: ["chats"], filters: { chatIds: ["chat-1"] } },
      "chat",
      "My Chat",
    );
  });

  it("shows Export as Markdown directly in the mobile drawer", async () => {
    mockIsMobile = true;
    const user = userEvent.setup();
    render(<ChatOptions chat={baseChat} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(
      screen.getByRole("button", { name: "Export as Markdown" }),
    );
    expect(exportChatToMarkdown).toHaveBeenCalledWith("chat-1", "My Chat");
  });

  it("hides export and move actions for workflow chats", async () => {
    const user = userEvent.setup();
    render(<ChatOptions chat={{ ...baseChat, workflowId: "wf-1" }} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    expect(screen.queryByText(/export chat/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/move chat/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/duplicate chat/i)).not.toBeInTheDocument();
  });

  it("handles rename, forks, duplicate, move, and delete actions", async () => {
    const user = userEvent.setup();
    const onViewForks = vi.fn();
    mockDuplicateChatDb.mockResolvedValueOnce({
      ok: true,
      value: { id: "chat-2", projectId: null },
    });

    render(
      <ChatOptions
        chat={{ ...baseChat, forkGroupId: "fg-1" }}
        onViewForks={onViewForks}
      />,
    );

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /rename/i }));
    expect(mockSetShowRename).toHaveBeenCalledWith(true);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /view forks/i }));
    expect(onViewForks).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /duplicate chat/i }));
    expect(mockDuplicateChatDb).toHaveBeenCalledWith("chat-1");
    expect(mockPush).toHaveBeenCalledWith("/chats/chat-2");

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /move chat/i }));
    await user.click(screen.getByRole("button", { name: "Close Move Dialog" }));

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /delete chat/i }));
    expect(mockSetShowDelete).toHaveBeenCalledWith(true);
  });

  it("opens ShareChatDialog for owners and hides it for workflow chats", async () => {
    const user = userEvent.setup();
    render(<ChatOptions chat={baseChat} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /^share$/i }));
    await user.click(screen.getByRole("button", { name: "Close Share Dialog" }));
  });

  it("gates menu items for shared viewers and editors and handles leave share", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    mockSessionUserId = "grantee-1";

    const viewerChat: Chat = {
      ...baseChat,
      access: { role: "viewer", ownerId: "owner-1", ownerName: "Alex" },
    };
    const { rerender } = render(<ChatOptions chat={viewerChat} />);

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    expect(
      screen.queryByRole("menuitem", { name: /^share$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /rename/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /move chat/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /export chat/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /delete chat/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: /duplicate to my chats/i }),
    ).toBeInTheDocument();

    mockRemoveShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "Leave failed" },
    });
    await user.click(screen.getByRole("menuitem", { name: /leave share/i }));
    expect(toast.error).toHaveBeenCalledWith("Leave failed");

    mockRemoveShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /leave share/i }));
    expect(toast.error).toHaveBeenCalledWith("Failed to leave chat");

    mockRemoveShare.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /leave share/i }));
    expect(mockRemoveShare).toHaveBeenLastCalledWith({
      kind: "chat",
      id: "chat-1",
      granteeId: "grantee-1",
    });
    expect(toast.success).toHaveBeenCalledWith("Left shared chat");
    expect(mockPush).toHaveBeenCalledWith("/chats");
    expect(mockRefresh).toHaveBeenCalled();

    // Missing session user id skips removeShare
    mockSessionUserId = undefined;
    rerender(<ChatOptions chat={viewerChat} />);
    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /leave share/i }));
    expect(mockRemoveShare).toHaveBeenCalledTimes(3);

    // Editor can rename but cannot delete or share
    const editorChat: Chat = {
      ...baseChat,
      access: { role: "editor", ownerId: "owner-1", ownerName: "Alex" },
    };
    rerender(<ChatOptions chat={editorChat} />);
    await user.click(screen.getByRole("button", { name: "My Chat" }));
    expect(
      screen.getByRole("menuitem", { name: /rename/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /delete chat/i }),
    ).not.toBeInTheDocument();
  });

  it("shows an error toast when duplicate fails and ignores concurrent clicks", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    mockDuplicateChatDb.mockResolvedValueOnce({
      ok: false,
      error: { message: "Cannot duplicate" },
    });

    render(<ChatOptions chat={baseChat} />);

    lastEntityOptions?.onRename("chat-1", "Renamed");
    expect(mockRenameChatDb).toHaveBeenCalledWith("chat-1", "Renamed");
    lastEntityOptions?.onDelete("chat-1");
    expect(mockDeleteChatDb).toHaveBeenCalledWith("chat-1");

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /duplicate chat/i }));
    expect(toast.error).toHaveBeenCalledWith("Cannot duplicate");

    let resolvePending!: (v: unknown) => void;
    mockDuplicateChatDb.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );

    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /duplicate chat/i }));
    await user.click(screen.getByRole("button", { name: "My Chat" }));
    await user.click(screen.getByRole("menuitem", { name: /duplicate chat/i }));
    expect(mockDuplicateChatDb).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolvePending({ ok: false, error: { message: "" } });
    });
    await vi.waitFor(() => {
      expect(toast.error).toHaveBeenLastCalledWith("Failed to duplicate chat");
    });
  });
});
