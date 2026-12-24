import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockNotFound,
  mockUseParams,
  mockUseResourceHydration,
  mockCreateChat,
  mockDeleteAgent,
  mockPush,
  mockToastSuccess,
  mockToastError,
  mockSetTab,
} = vi.hoisted(() => ({
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockUseParams: vi.fn(),
  mockUseResourceHydration: vi.fn(),
  mockCreateChat: vi.fn(),
  mockDeleteAgent: vi.fn(),
  mockPush: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockSetTab: vi.fn(),
}));

let currentAgentTab = "chats";

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
  useParams: mockUseParams,
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({ withOptions: () => ({}) }),
  },
  useQueryState: (key: string) =>
    key === "q" ? ["", vi.fn()] : [currentAgentTab, mockSetTab],
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock("@/actions/agents/delete-agent", () => ({
  deleteAgent: (...args: unknown[]) => mockDeleteAgent(...args),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => mockUseResourceHydration(),
}));

vi.mock("@/hooks/chat/use-create-chat", () => ({
  useCreateChat: () => mockCreateChat,
}));

vi.mock("@/components/agent/agent-config-tabs", () => ({
  AgentConfigTabPanels: () => <div />,
  AGENT_CONFIG_TABS: [],
}));

import AgentDetailPage from "@/app/(main)/agents/[id]/page";
import { useAppStore } from "@/lib/store/use-app-store";

class TestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return <div data-testid="error-boundary">{this.state.error.message}</div>;
    }
    return this.props.children;
  }
}

describe("AgentDetailPage", () => {
  const mockLoadAgents = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    currentAgentTab = "chats";
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    mockUseResourceHydration.mockReturnValue({ isLoading: false });
    useAppStore.setState({
      agents: [],
      chats: {},
      mcpServers: [],
      skills: [],
      loadAgents: mockLoadAgents,
      loadChats: vi.fn(),
      deleteAgent: vi.fn(),
    });
  });

  it("calls notFound on malformed percent-encoded id", () => {
    mockUseParams.mockReturnValue({ id: "%E0%A4%A" });
    expect(() => render(<AgentDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("calls notFound when id is 'new'", () => {
    mockUseParams.mockReturnValue({ id: "new" });
    expect(() => render(<AgentDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("renders built-in agent immediately with 0 refreshes", () => {
    mockUseParams.mockReturnValue({ id: "builtin%3Aresearcher" });
    render(<AgentDetailPage />);
    expect(mockLoadAgents).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Built-in System Agent — Read-Only/i),
    ).toBeInTheDocument();
  });

  it("settles to notFound on empty store after 1 refresh (no infinite skeleton)", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockUseParams.mockReturnValue({ id: "missing-agent" });

    render(
      <TestErrorBoundary>
        <AgentDetailPage />
      </TestErrorBoundary>,
    );

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockLoadAgents).toHaveBeenCalledTimes(1);
      expect(mockNotFound).toHaveBeenCalled();
    });
    expect(screen.getByTestId("error-boundary")).toHaveTextContent(
      "NEXT_NOT_FOUND",
    );
    consoleSpy.mockRestore();
  });

  it("refreshes again when navigating from unseen ID A to unseen ID B", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockUseParams.mockReturnValue({ id: "unseen-a" });
    mockLoadAgents.mockImplementationOnce(async () => {
      useAppStore.setState({
        agents: [
          {
            id: "unseen-a",
            userId: "user-1",
            name: "Agent A",
            description: "Desc",
            prompt: "",
            modelId: null,
            tools: [],
            skillMode: "dynamic",
            skillIds: [],
            promptMode: "all",
            promptIds: [],
            subagentIds: [],
            knowledgebaseId: null,
            guardrails: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      });
      return true;
    });

    const { rerender } = render(
      <TestErrorBoundary>
        <AgentDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadAgents).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Agent A")).toBeInTheDocument();
    });

    mockUseParams.mockReturnValue({ id: "unseen-b" });
    rerender(
      <TestErrorBoundary>
        <AgentDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadAgents).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("renders builtin:kb-reader without New Chat button and blocks danger tab", () => {
    mockUseParams.mockReturnValue({ id: "builtin%3Akb-reader" });
    currentAgentTab = "danger";
    render(<AgentDetailPage />);
    expect(
      screen.queryByRole("button", { name: /new chat/i }),
    ).not.toBeInTheDocument();
  });

  it("filters chats, creates chat, and handles delete ok/!ok/catch", async () => {
    const user = userEvent.setup();
    mockUseParams.mockReturnValue({ id: "agent-1" });
    useAppStore.setState({
      agents: [
        {
          id: "agent-1",
          userId: "user-1",
          name: "Custom Agent",
          description: "Desc",
          prompt: "",
          modelId: null,
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          subagentIds: [],
          knowledgebaseId: null,
          guardrails: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      chats: {
        c1: {
          id: "c1",
          userId: "user-1",
          title: "Alpha Chat",
          agentId: "agent-1",
          projectId: null,
          knowledgebaseId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      },
    });

    const { rerender } = render(<AgentDetailPage />);

    await user.click(screen.getByRole("button", { name: /new chat/i }));
    expect(mockCreateChat).toHaveBeenCalledWith("New Chat", undefined, "agent-1");

    const searchInput = screen.getByPlaceholderText(/search chats/i);
    await user.type(searchInput, "Alpha");
    expect(screen.getByText("Alpha Chat")).toBeInTheDocument();

    currentAgentTab = "danger";
    rerender(<AgentDetailPage />);

    mockDeleteAgent.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    let confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete agent");
    });

    mockDeleteAgent.mockRejectedValueOnce(new Error("boom"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete agent");
    });

    mockDeleteAgent.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Agent deleted");
      expect(mockPush).toHaveBeenCalledWith("/agents");
    });
  });

  it("handles non-string params.id, failed listChats, and rejected listChats", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { listChats } = await import("@/actions/chats/list-chats");
    vi.mocked(listChats).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "fail" },
    } as any);
    mockUseParams.mockReturnValue({ id: ["bad"] });

    const { unmount } = render(
      <TestErrorBoundary>
        <AgentDetailPage />
      </TestErrorBoundary>,
    );
    await waitFor(() => {
      expect(mockNotFound).toHaveBeenCalled();
    });
    unmount();

    vi.mocked(listChats).mockRejectedValueOnce(new Error("chats fail"));
    render(
      <TestErrorBoundary>
        <AgentDetailPage />
      </TestErrorBoundary>,
    );
    await waitFor(() => {
      expect(mockNotFound).toHaveBeenCalledTimes(2);
    });
    consoleSpy.mockRestore();
  });
});
