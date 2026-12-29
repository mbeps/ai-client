import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import type { Agent } from "@/types/agent/agent";
import type { Chat } from "@/types/chat/chat";
import type { Project } from "@/types/project/project";

const { mockListChats, mockListProjects, mockListAgents } = vi.hoisted(() => ({
  mockListChats: vi.fn(),
  mockListProjects: vi.fn(),
  mockListAgents: vi.fn(),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: (...args: unknown[]) => mockListChats(...args),
}));

vi.mock("@/actions/projects/list-projects", () => ({
  listProjects: (...args: unknown[]) => mockListProjects(...args),
}));

vi.mock("@/actions/agents/list-agents", () => ({
  listAgents: (...args: unknown[]) => mockListAgents(...args),
}));

vi.mock("@/components/agent/agent-card", () => ({
  AgentCard: ({ agent }: { agent: Agent }) => (
    <div data-testid={`agent-card-${agent.id}`}>{agent.name}</div>
  ),
}));

vi.mock("@/components/chat/chat-card", () => ({
  ChatCard: ({ chat }: { chat: Chat }) => (
    <div data-testid={`chat-card-${chat.id}`} data-workflow-id={chat.workflowId ?? ""}>
      {chat.title}
    </div>
  ),
}));

vi.mock("@/components/project/project-card", () => ({
  ProjectCard: ({ project }: { project: Project }) => (
    <div data-testid={`project-card-${project.id}`}>{project.name}</div>
  ),
}));

import SearchPage from "@/app/(main)/search/page";
import { SearchClient } from "@/app/(main)/search/_components/search-client";

const NOW = new Date("2026-06-01T12:00:00.000Z");

describe("SearchPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps workflowId, projects, and custom agents alongside built-in agents", async () => {
    mockListChats.mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "chat-1",
          title: "Workflow Run Chat",
          projectId: null,
          agentId: null,
          workflowId: "wf-123",
          knowledgebaseId: null,
          currentLeafId: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "chat-2",
          title: "Regular Chat",
          projectId: "proj-1",
          agentId: "agent-1",
          workflowId: null,
          knowledgebaseId: "kb-1",
          currentLeafId: "msg-1",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });
    mockListProjects.mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "proj-1",
          userId: "user-1",
          name: "Alpha Project",
          description: null,
          globalPrompt: null,
          tools: null,
          skillMode: "dynamic",
          skillIds: null,
          promptMode: null,
          promptIds: null,
          knowledgebaseId: null,
          subagentIds: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });
    mockListAgents.mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "agent-1",
          userId: "user-1",
          name: "Custom Coder",
          description: "Writes TypeScript",
          prompt: "Be concise",
          subagentPrompt: null,
          modelId: null,
          reasoningEffort: null,
          knowledgebaseIds: [],
          tools: null,
          skillMode: "dynamic",
          skillIds: [],
          promptMode: null,
          promptIds: [],
          subagentIds: ["builtin:researcher"],
          guardrails: null,
          usedByCount: 3,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });

    const element = await SearchPage();
    render(element);

    expect(mockListChats).toHaveBeenCalledWith({ includeWorkflowChats: true });
    const wfChat = screen.getByTestId("chat-card-chat-1");
    expect(wfChat).toHaveAttribute("data-workflow-id", "wf-123");
    const regularChat = screen.getByTestId("chat-card-chat-2");
    expect(regularChat).toHaveAttribute("data-workflow-id", "");
    expect(screen.getByTestId("project-card-proj-1")).toHaveTextContent(
      "Alpha Project",
    );
    expect(screen.getByTestId("agent-card-agent-1")).toHaveTextContent(
      "Custom Coder",
    );
    for (const builtIn of BUILT_IN_AGENTS) {
      expect(screen.getByTestId(`agent-card-${builtIn.id}`)).toBeInTheDocument();
    }
    expect(element.props.initialAgents.find((a: Agent) => a.id === "agent-1")?.usedByCount).toBe(3);
  });

  it("propagates thrown redirects/errors instead of swallowing them", async () => {
    const redirectErr = new Error("NEXT_REDIRECT");
    mockListChats.mockRejectedValueOnce(redirectErr);
    mockListProjects.mockResolvedValueOnce({ ok: true, value: [] });
    mockListAgents.mockResolvedValueOnce({ ok: true, value: [] });

    await expect(SearchPage()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("identifies unavailable sections and keeps available data", async () => {
    mockListChats.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" } });
    mockListProjects.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" } });
    mockListAgents.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" } });

    const element = await SearchPage();
    render(element);

    expect(screen.getByText("Could not load chats, projects, custom agents. Refresh to try again.")).toBeInTheDocument();
    expect(screen.queryByTestId(/chat-card-/)).toBeNull();
    expect(screen.queryByTestId(/project-card-/)).toBeNull();
    expect(screen.getByTestId(`agent-card-${BUILT_IN_AGENTS[0].id}`)).toBeInTheDocument();
  });

  it("redirects an expired session instead of rendering empty search results", async () => {
    mockListChats.mockResolvedValueOnce({ ok: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
    mockListProjects.mockResolvedValueOnce({ ok: true, value: [] });
    mockListAgents.mockResolvedValueOnce({ ok: true, value: [] });
    await expect(SearchPage()).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("SearchClient", () => {
  const chats: Chat[] = [
    {
      id: "c1",
      title: "Architecture Discussion",
      createdAt: NOW,
      updatedAt: NOW,
      messages: {},
      currentLeafId: null,
    },
  ];
  const projects: Project[] = [
    {
      id: "p1",
      userId: "u1",
      name: "Apollo",
      description: "Kubernetes deployment automation",
      globalPrompt: "",
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      knowledgebaseId: null,
      subagentIds: [],
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];
  const agents: Agent[] = [
    {
      id: "a1",
      userId: "u1",
      name: "Reviewer",
      description: "Performs security audit on PRs",
      prompt: "",
      subagentPrompt: "",
      modelId: null,
      reasoningEffort: null,
      knowledgebaseIds: [],
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      subagentIds: [],
      guardrails: DEFAULT_AGENT_GUARDRAILS,
      isBuiltIn: false,
      isOrchestrator: false,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];

  it("filters projects and agents by description as well as name", () => {
    render(
      <SearchClient
        initialChats={chats}
        initialProjects={projects}
        initialAgents={agents}
      />,
    );

    const input = screen.getByPlaceholderText("Search everything...");
    fireEvent.change(input, { target: { value: "kubernetes" } });
    expect(screen.getByTestId("project-card-p1")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-card-a1")).toBeNull();
    expect(screen.queryByTestId("chat-card-c1")).toBeNull();

    fireEvent.change(input, { target: { value: "security audit" } });
    expect(screen.getByTestId("agent-card-a1")).toBeInTheDocument();
    expect(screen.queryByTestId("project-card-p1")).toBeNull();

    fireEvent.change(input, { target: { value: "architecture" } });
    expect(screen.getByTestId("chat-card-c1")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-card-a1")).toBeNull();
  });

  it("filters by resource type and shows empty state when nothing matches", () => {
    render(
      <SearchClient
        initialChats={chats}
        initialProjects={projects}
        initialAgents={agents}
      />,
    );

    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: "Projects" }));
    expect(screen.getByTestId("project-card-p1")).toBeInTheDocument();
    expect(screen.queryByTestId("agent-card-a1")).toBeNull();
    expect(screen.queryByTestId("chat-card-c1")).toBeNull();

    const input = screen.getByPlaceholderText("Search everything...");
    fireEvent.change(input, { target: { value: "nonexistent-xyz" } });
    expect(
      screen.getByText("No resources found matching your search."),
    ).toBeInTheDocument();
  });
});
