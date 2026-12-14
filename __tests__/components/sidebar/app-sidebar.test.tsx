import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import { clearHydrationState } from "@/lib/store/hydrated-resources";

// Mutable store state — mutate per test in beforeEach
const mockStoreState = {
  chats: {} as Record<string, any>,
  loadChats: vi.fn(),
};

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: any) => selector(mockStoreState),
}));

const mockUsePathname = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: vi.fn(() => ({
      data: {
        user: { name: "Test User", email: "test@example.com" },
      },
    })),
    signOut: vi.fn(),
  },
}));

vi.mock("@/components/sidebar/sidebar-user-footer", () => ({
  SidebarUserFooter: () => <div data-testid="sidebar-user-footer">User Footer</div>,
}));

const mockChatOptions = vi.fn();
vi.mock("@/components/chat/chat-options", () => ({
  ChatOptions: (props: unknown) => {
    mockChatOptions(props);
    return null;
  },
}));

describe("AppSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePathname.mockReturnValue("/");
    mockStoreState.chats = {};
    mockStoreState.loadChats = vi.fn();
  });

  it("renders Workflows dropdown trigger and Running Jobs navigation buttons in order", async () => {
    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const workflowsButton = screen.getByRole("button", { name: /workflows/i });
    expect(workflowsButton).toBeInTheDocument();

    const runningJobsLink = screen.getByRole("link", { name: /running jobs/i });
    expect(runningJobsLink).toBeInTheDocument();
    expect(runningJobsLink).toHaveAttribute("href", ROUTES.JOBS.path);
  });

  it("opens Workflows dropdown with Translation and Visual Workflows items", async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const workflowsButton = screen.getByRole("button", { name: /workflows/i });
    await user.click(workflowsButton);

    const translationLink = screen.getByRole("menuitem", { name: /translation/i });
    expect(translationLink).toBeInTheDocument();
    expect(translationLink).toHaveAttribute("href", ROUTES.WORKFLOWS.TRANSLATION.path);

    const workflowsLink = screen.getByRole("menuitem", {
      name: new RegExp(ROUTES.WORKFLOWS.AUTOMATIONS.name, "i"),
    });
    expect(workflowsLink).toBeInTheDocument();
    expect(workflowsLink).toHaveAttribute("href", ROUTES.WORKFLOWS.AUTOMATIONS.path);
  });

  it("marks the active chat with data-active=true when pathname matches its href", async () => {
    const chatId = "chat-active-abc";
    const chatHref = ROUTES.CHATS.detail(chatId);

    mockStoreState.chats = {
      [chatId]: {
        id: chatId,
        title: "Active Chat",
        projectId: null,
        assistantId: null,
        updatedAt: new Date().toISOString(),
        messages: {},
        currentLeafId: null,
      },
    };
    mockUsePathname.mockReturnValue(chatHref);

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const chatLink = screen.getByRole("link", { name: /active chat/i });
    expect(chatLink).toHaveAttribute("data-active", "true");
  });

  it("does NOT mark a chat active when pathname differs from its href", async () => {
    const chatId = "chat-inactive-xyz";

    mockStoreState.chats = {
      [chatId]: {
        id: chatId,
        title: "Inactive Chat",
        projectId: null,
        assistantId: null,
        updatedAt: new Date().toISOString(),
        messages: {},
        currentLeafId: null,
      },
    };
    mockUsePathname.mockReturnValue("/chats/some-other-chat");

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const chatLink = screen.getByRole("link", { name: /inactive chat/i });
    expect(chatLink).toHaveAttribute("data-active", "false");
  });

  it("limits recent chats to 9 and renders 'See all' button linking to /chats", async () => {
    // Populate store with 15 chats
    const chats: Record<string, any> = {};
    for (let i = 1; i <= 15; i++) {
      const id = `chat-${i}`;
      chats[id] = {
        id,
        title: `Chat ${i}`,
        projectId: null,
        assistantId: null,
        updatedAt: new Date(2026, 0, i),
        messages: {},
        currentLeafId: null,
      };
    }
    mockStoreState.chats = chats;
    mockUsePathname.mockReturnValue("/");

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    // Expect 'See all' link to be rendered pointing to ROUTES.CHATS.path
    const seeAllLink = screen.getByRole("link", { name: /see all/i });
    expect(seeAllLink).toBeInTheDocument();
    expect(seeAllLink).toHaveAttribute("href", ROUTES.CHATS.path);

    // Only chats 15 down to 7 (9 items) should be rendered
    for (let i = 7; i <= 15; i++) {
      expect(screen.getByRole("link", { name: new RegExp(`^Chat ${i}$`, "i") })).toBeInTheDocument();
    }
    // Older chats (1 to 6) should not be rendered
    for (let i = 1; i <= 6; i++) {
      expect(screen.queryByRole("link", { name: new RegExp(`^Chat ${i}$`, "i") })).not.toBeInTheDocument();
    }
  });

  it("marks 'See all' active when on /chats path", async () => {
    mockStoreState.chats = {};
    mockUsePathname.mockReturnValue(ROUTES.CHATS.path);

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const seeAllLink = screen.getByRole("link", { name: /see all/i });
    expect(seeAllLink).toHaveAttribute("data-active", "true");
  });

  it("excludes workflow chats from the sidebar even when present in store", async () => {
    mockStoreState.chats = {
      "chat-normal": {
        id: "chat-normal",
        title: "Normal Chat",
        projectId: null,
        workflowId: null,
        updatedAt: new Date("2026-11-26T10:00:00Z"),
        messages: {},
        currentLeafId: null,
      },
      "chat-workflow": {
        id: "chat-workflow",
        title: "Builder: My Workflow",
        projectId: null,
        workflowId: "wf-1",
        updatedAt: new Date("2026-11-26T12:00:00Z"),
        messages: {},
        currentLeafId: null,
      },
    };
    mockUsePathname.mockReturnValue("/");

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    expect(
      screen.getByRole("link", { name: /normal chat/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /builder: my workflow/i }),
    ).not.toBeInTheDocument();
  });

  it("renders 'New Chat' as a link to '/' and resets draft chat state on click", async () => {
    const user = userEvent.setup();
    const { NEW_CHAT_TOOLS_KEY, useChatToolsStore } = await import(
      "@/lib/store/use-chat-tools-store"
    );
    useChatToolsStore.getState().clearAll();
    useChatToolsStore
      .getState()
      .setChatTools(NEW_CHAT_TOOLS_KEY, ["srv:tool:stale"]);

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    const newChatLink = screen.getByRole("link", { name: /new chat/i });
    expect(newChatLink).toHaveAttribute("href", ROUTES.HOME.path);

    const prevNonce = useChatToolsStore.getState().draftResetNonce;
    await user.click(newChatLink);

    expect(
      useChatToolsStore.getState().toolsByChat[NEW_CHAT_TOOLS_KEY],
    ).toBeUndefined();
    expect(useChatToolsStore.getState().draftResetNonce).toBe(prevNonce + 1);
  });

  it("marks Search, Projects, Agents, Knowledgebases, and Running Jobs active when pathname matches", async () => {
    const cases: Array<[string, RegExp]> = [
      [ROUTES.SEARCH.path, /search/i],
      [ROUTES.PROJECTS.detail("p-1"), /projects/i],
      [ROUTES.AGENTS.detail("a-1"), /agents/i],
      [ROUTES.KNOWLEDGEBASES.detail("kb-1"), /knowledgebases/i],
      [ROUTES.JOBS.path, /running jobs/i],
    ];

    for (const [path, label] of cases) {
      mockUsePathname.mockReturnValue(path);
      const { unmount } = render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("data-active", "true");
      unmount();
    }
  });

  it("links agent chats to ROUTES.AGENTS.chat and suppresses redirectPath on non-active chat delete", async () => {
    mockStoreState.chats = {
      "chat-agent": {
        id: "chat-agent",
        title: "Agent Chat",
        projectId: null,
        agentId: "agent-1",
        workflowId: null,
        updatedAt: new Date("2026-11-26T12:00:00Z"),
        messages: {},
        currentLeafId: null,
      },
      "chat-plain": {
        id: "chat-plain",
        title: "Plain Chat",
        projectId: null,
        agentId: null,
        workflowId: null,
        updatedAt: new Date("2026-11-26T10:00:00Z"),
        messages: {},
        currentLeafId: null,
      },
    };
    const agentHref = ROUTES.AGENTS.chat("agent-1", "chat-agent");
    mockUsePathname.mockReturnValue(agentHref);

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    expect(screen.getByRole("link", { name: /agent chat/i })).toHaveAttribute("href", agentHref);
    const calls = mockChatOptions.mock.calls.map((c) => c[0] as { chat: { id: string }; redirectPath?: string });
    const activeCall = calls.find((c) => c.chat.id === "chat-agent");
    const inactiveCall = calls.find((c) => c.chat.id === "chat-plain");
    expect(activeCall?.redirectPath).toBe(ROUTES.CHATS.path);
    expect(inactiveCall?.redirectPath).toBe("");
  });

  it("discards listChats() result when clearHydrationState() runs or component unmounts mid-flight", async () => {
    const { listChats } = await import("@/actions/chats/list-chats");
    let resolveList!: (val: unknown) => void;
    vi.mocked(listChats).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveList = resolve;
      }) as never,
    );

    render(
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>
      </TooltipProvider>,
    );

    clearHydrationState();
    await act(async () => {
      resolveList({ ok: true, value: [{ id: "stale-chat" }] });
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(mockStoreState.loadChats).not.toHaveBeenCalled();

    let resolveUnmount!: (val: unknown) => void;
    vi.mocked(listChats).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveUnmount = resolve;
      }) as never,
    );
    const { unmount } = render(
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>
      </TooltipProvider>,
    );
    unmount();
    await act(async () => {
      resolveUnmount({ ok: true, value: [{ id: "unmounted-chat" }] });
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(mockStoreState.loadChats).not.toHaveBeenCalled();
  });
});
