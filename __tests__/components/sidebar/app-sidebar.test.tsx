import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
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
  SidebarUserFooter: ({ variant, onOpenAccount }: { variant?: string; onOpenAccount?: () => void }) => variant === "trigger" ? <button onClick={onOpenAccount}>Account</button> : <div data-testid="sidebar-user-footer">User Footer</div>,
}));

const mockChatOptions = vi.fn();
vi.mock("@/components/chat/chat-options", () => ({
  ChatOptions: (props: unknown) => {
    mockChatOptions(props);
    return null;
  },
}));

async function finishDrawerClose(drawer: HTMLElement) {
  expect(drawer).toHaveAttribute("data-state", "closed");
  // jsdom does not finish Vaul's exit animation.
  fireEvent(
    drawer,
    Object.assign(new Event("animationend"), {
      animationName: getComputedStyle(drawer).animationName,
    }),
  );
  await waitFor(() => expect(drawer).not.toBeInTheDocument());
}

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

  it("uses mobile drawer tabs and a direct Chats link instead of recent chats", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("innerWidth", 390);

    try {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
            <SidebarTrigger />
          </SidebarProvider>
        </TooltipProvider>,
      );

      const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });
      await user.click(trigger);
      const drawer = screen.getByRole("dialog", { name: "Navigation" });
      expect(drawer).toBeVisible();
      expect(screen.getByRole("link", { name: "Chats" })).toHaveAttribute(
        "href", ROUTES.CHATS.path,
      );
      expect(screen.queryByText("Recent Chats")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Workflows" }));
      expect(screen.getByRole("button", { name: "Back" })).toHaveFocus();
      expect(screen.getByRole("link", { name: "Translation" })).toHaveAttribute(
        "href", ROUTES.WORKFLOWS.TRANSLATION.path,
      );
      expect(screen.getByRole("link", { name: ROUTES.WORKFLOWS.AUTOMATIONS.name })).toHaveAttribute(
        "href", ROUTES.WORKFLOWS.AUTOMATIONS.path,
      );
      expect(screen.queryByRole("link", { name: "Chats" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("button", { name: "Workflows" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Account" }));
      expect(screen.getByTestId("sidebar-user-footer")).toBeVisible();
      expect(screen.getByRole("button", { name: "Back" })).toHaveFocus();

      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("button", { name: "Account" })).toHaveFocus();
      expect(screen.getByRole("link", { name: "Chats" })).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Workflows" }));
      await user.keyboard("{Escape}");
      await finishDrawerClose(drawer);
      await waitFor(() => expect(trigger).toHaveFocus());
      await user.click(trigger);
      expect(screen.getByRole("link", { name: "Chats" })).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Workflows" }));
      const workflowsDrawer = screen.getByRole("dialog", { name: "Navigation" });
      fireEvent.click(screen.getByRole("link", { name: "Translation" }));
      await finishDrawerClose(workflowsDrawer);

      await user.click(trigger);
      const menuDrawer = screen.getByRole("dialog", { name: "Navigation" });
      fireEvent.click(screen.getByRole("link", { name: "Chats" }));
      await finishDrawerClose(menuDrawer);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("closes an open drawer on desktop resize without reopening it on return to mobile", async () => {
    const changes = new EventTarget();
    const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: window.innerWidth < 768,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: changes.addEventListener.bind(changes),
      removeEventListener: changes.removeEventListener.bind(changes),
      dispatchEvent: changes.dispatchEvent.bind(changes),
    }));
    vi.stubGlobal("innerWidth", 390);

    try {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
            <SidebarTrigger />
          </SidebarProvider>
        </TooltipProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
      const drawer = screen.getByRole("dialog", { name: "Navigation" });

      act(() => {
        vi.stubGlobal("innerWidth", 1024);
        changes.dispatchEvent(new Event("change"));
      });
      await finishDrawerClose(drawer);
      expect(screen.getByRole("link", { name: "Recent Chats" })).toBeVisible();

      act(() => {
        vi.stubGlobal("innerWidth", 390);
        changes.dispatchEvent(new Event("change"));
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      media.mockRestore();
      vi.unstubAllGlobals();
    }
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

  it("keeps the desktop recent chats collapsible and hydrates the store", async () => {
    const { listChats } = await import("@/actions/chats/list-chats");
    vi.mocked(listChats).mockResolvedValueOnce({ ok: true, value: [] });
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>
      </TooltipProvider>,
    );

    await waitFor(() => expect(mockStoreState.loadChats).toHaveBeenCalledWith([], []));
    await user.click(screen.getByRole("button", { name: "Collapse" }));
    expect(screen.queryByRole("link", { name: "See all" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand" }));
    expect(screen.getByRole("link", { name: "See all" })).toBeVisible();
  });

  it("keeps desktop navigation available if recent-chat hydration fails", async () => {
    const { listChats } = await import("@/actions/chats/list-chats");
    vi.mocked(listChats).mockRejectedValueOnce(new Error("Network error"));

    await act(async () => {
      render(
        <TooltipProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>,
      );
    });

    expect(mockStoreState.loadChats).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "See all" })).toBeVisible();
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
      [ROUTES.KNOWLEDGEBASES.detail("kb-1"), /knowledge bases/i],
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
