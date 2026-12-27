import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockNotFound,
  mockGetAgent,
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
  mockGetAgent: vi.fn(),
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

vi.mock("@/actions/agents/get-agent", () => ({
  getAgent: (...args: unknown[]) => mockGetAgent(...args),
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
import { AgentDetailClient } from "@/components/agent/agent-detail-client";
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

describe("AgentDetailPage (server)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
  });

  it("calls notFound on malformed percent-encoded id", async () => {
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "%E0%A4%A" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("calls notFound when id is 'new' or empty", async () => {
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "new" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders built-in agent without calling getAgent", async () => {
    const element = await AgentDetailPage({
      params: Promise.resolve({ id: "builtin%3Aresearcher" }),
    });
    expect(mockGetAgent).not.toHaveBeenCalled();
    expect(element.props.agentId).toBe("builtin:researcher");
  });

  it("calls notFound when getAgent returns NOT_FOUND or FORBIDDEN (C6-02)", async () => {
    mockGetAgent.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "missing-id" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    mockGetAgent.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "forbidden-id" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("throws on transient errors from getAgent", async () => {
    mockGetAgent.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "DB down" },
    });
    await expect(
      AgentDetailPage({ params: Promise.resolve({ id: "err-id" }) }),
    ).rejects.toThrow("DB down");
  });

  it("passes mapped agent from getAgent to AgentDetailClient", async () => {
    const now = new Date("2026-06-01T12:00:00Z");
    mockGetAgent.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "agent-1",
        userId: "user-1",
        name: "Custom Agent",
        description: "Desc",
        prompt: "Be nice",
        subagentPrompt: null,
        modelId: null,
        reasoningEffort: null,
        knowledgebaseIds: [],
        tools: null,
        skillMode: "dynamic",
        skillIds: [],
        promptMode: "all",
        promptIds: [],
        subagentIds: [],
        guardrails: null,
        isOrchestrator: false,
        createdAt: now,
        updatedAt: now,
      },
    });
    const element = await AgentDetailPage({
      params: Promise.resolve({ id: "agent-1" }),
    });
    expect(element.props.initialAgent.name).toBe("Custom Agent");
  });
});

describe("AgentDetailClient", () => {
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

  it("renders built-in agent immediately with 0 refreshes", () => {
    render(<AgentDetailClient agentId="builtin:researcher" />);
    expect(mockLoadAgents).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Built-in System Agent — Read-Only/i),
    ).toBeInTheDocument();
  });

  it("settles to notFound on empty store after 1 refresh", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <TestErrorBoundary>
        <AgentDetailClient agentId="missing-agent" />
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

  it("renders builtin:kb-reader without New Chat button and blocks danger tab", () => {
    currentAgentTab = "danger";
    render(<AgentDetailClient agentId="builtin:kb-reader" />);
    expect(
      screen.queryByRole("button", { name: /new chat/i }),
    ).not.toBeInTheDocument();
  });

  it("filters chats, creates chat, and handles delete ok/!ok/catch", async () => {
    const user = userEvent.setup();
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

    const { rerender } = render(<AgentDetailClient agentId="agent-1" />);

    await user.click(screen.getByRole("button", { name: /new chat/i }));
    expect(mockCreateChat).toHaveBeenCalledWith("New Chat", undefined, "agent-1");

    const searchInput = screen.getByPlaceholderText(/search chats/i);
    await user.type(searchInput, "Alpha");
    expect(screen.getByText("Alpha Chat")).toBeInTheDocument();

    currentAgentTab = "danger";
    rerender(<AgentDetailClient agentId="agent-1" />);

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
});
