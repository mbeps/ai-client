import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EntityOptions } from "@/components/shared/entity-options";

const mockPathname = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: mockPathname,
}));

const mockUseKnowledgebases = vi.hoisted(() =>
  vi.fn(() => ({ normalizedKnowledgebases: [] as Array<{ id: string }> })),
);
vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: mockUseKnowledgebases,
}));

const mockState = vi.hoisted(() => ({
  chats: {} as Record<string, { id: string }>,
  projects: [{ id: "proj-1", name: "Project 1" }],
  agents: [{ id: "builtin:researcher", name: "Researcher" }],
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: typeof mockState) => unknown) =>
    selector(mockState),
}));

vi.mock("@/components/chat/chat-options", () => ({
  ChatOptions: ({ chat }: { chat: { id: string } }) => (
    <div data-testid="chat-options">{chat.id}</div>
  ),
}));
vi.mock("@/components/project/project-options", () => ({
  ProjectOptions: ({ project }: { project: { id: string } }) => (
    <div data-testid="project-options">{project.id}</div>
  ),
}));
vi.mock("@/components/agent/agent-options", () => ({
  AgentOptions: ({ agent }: { agent: { id: string } }) => (
    <div data-testid="agent-options">{agent.id}</div>
  ),
}));
vi.mock("@/components/knowledgebase/knowledgebase-options", () => ({
  KnowledgebaseOptions: ({ kb }: { kb: { id: string } }) => (
    <div data-testid="kb-options">{kb.id}</div>
  ),
}));

describe("EntityOptions (UNIFIED-09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.chats = {};
  });

  it("never falls back to ProjectOptions on /projects/[id]/[chatId] before chat hydrates", () => {
    mockPathname.mockReturnValue("/projects/proj-1/chat-unhydrated");
    const { container } = render(<EntityOptions />);

    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("project-options")).not.toBeInTheDocument();
    expect(mockUseKnowledgebases).toHaveBeenCalledWith({ enabled: false });
  });

  it("renders ChatOptions on /projects/[id]/[chatId] once chat hydrates", () => {
    mockState.chats = { "chat-1": { id: "chat-1" } };
    mockPathname.mockReturnValue("/projects/proj-1/chat-1");
    render(<EntityOptions />);

    expect(screen.getByTestId("chat-options")).toHaveTextContent("chat-1");
  });

  it("decodes encoded built-in agent IDs on /agents/builtin%3Aresearcher", () => {
    mockPathname.mockReturnValue("/agents/builtin%3Aresearcher");
    render(<EntityOptions />);

    expect(screen.getByTestId("agent-options")).toHaveTextContent(
      "builtin:researcher",
    );
  });

  it("enables useKnowledgebases only on /knowledgebases/[id]", () => {
    mockUseKnowledgebases.mockReturnValue({
      normalizedKnowledgebases: [{ id: "kb-1" }],
    });
    mockPathname.mockReturnValue("/knowledgebases/kb-1");
    render(<EntityOptions />);

    expect(mockUseKnowledgebases).toHaveBeenCalledWith({ enabled: true });
    expect(screen.getByTestId("kb-options")).toHaveTextContent("kb-1");
  });
});
