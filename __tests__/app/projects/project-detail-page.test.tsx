import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/types/project/project";

const {
  mockDeleteProject,
  mockPush,
  mockRefresh,
  mockNotFound,
  mockUseParams,
  mockUseResourceHydration,
  mockCreateChat,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockDeleteProject: vi.fn(),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockUseParams: vi.fn(),
  mockUseResourceHydration: vi.fn(),
  mockCreateChat: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

let currentProjectTab = "danger";

vi.mock("next/navigation", () => ({
  notFound: () => mockNotFound(),
  useParams: mockUseParams,
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({ withOptions: () => ({}) }),
  },
  useQueryState: (key: string) =>
    key === "q" ? ["", vi.fn()] : [currentProjectTab, vi.fn()],
}));

vi.mock("@/actions/projects/delete-project", () => ({
  deleteProject: (...args: unknown[]) => mockDeleteProject(...args),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => mockUseResourceHydration(),
}));

vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({
    normalizedKnowledgebases: [
      { id: "kb-1", name: "KB 1", description: "", documentCount: 1 },
    ],
  }),
}));

vi.mock("@/hooks/chat/use-create-chat", () => ({
  useCreateChat: () => mockCreateChat,
}));

vi.mock("@/components/project/project-prompt-tab", () => ({
  ProjectPromptTab: (props: any) => (
    <div data-testid="project-prompt-tab">
      <button type="button" onClick={() => props.onGlobalPromptChange("gp")}>
        change-gp
      </button>
      <button type="button" onClick={() => props.onPromptModeChange("none")}>
        change-pm
      </button>
    </div>
  ),
}));

vi.mock("@/components/project/project-knowledgebase-tab", () => ({
  ProjectKnowledgebaseTab: (props: any) => (
    <div data-testid="project-kb-tab">
      <button type="button" onClick={() => props.onSelectKbId("kb-1")}>
        select-kb
      </button>
    </div>
  ),
}));

vi.mock("@/components/shared/skills-config-tab", () => ({
  SkillsConfigTab: (props: any) => (
    <div data-testid="skills-config-tab">
      <button type="button" onClick={() => props.onSkillModeChange("manual")}>
        mode-manual
      </button>
      <button type="button" onClick={() => props.onToggleSkill("sk-1")}>
        toggle-skill
      </button>
      <button type="button" onClick={() => props.onSelectSkills(["sk-1"])}>
        select-skills
      </button>
    </div>
  ),
}));

vi.mock("@/components/shared/subagents-config-tab", () => ({
  SubagentsConfigTab: (props: any) => (
    <div data-testid="subagents-config-tab">
      <button type="button" onClick={() => props.onToggleSubagent("ag-1")}>
        toggle-subagent
      </button>
    </div>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

import ProjectPage from "@/app/(main)/projects/[id]/page";
import { useAppStore } from "@/lib/store/use-app-store";

const PROJECT: Project = {
  id: "proj-1",
  userId: "user-1",
  name: "Test Project",
  description: "",
  globalPrompt: "",
  tools: [],
  skillMode: "dynamic",
  skillIds: [],
  promptMode: "all",
  promptIds: [],
  subagentIds: [],
  knowledgebaseId: null,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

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

describe("ProjectPage deletion", () => {
  const mockLoadProjects = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    currentProjectTab = "danger";
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    mockUseParams.mockReturnValue({ id: "proj-1" });
    mockUseResourceHydration.mockReturnValue({ isLoading: false });
    useAppStore.setState({
      projects: [PROJECT],
      agents: [],
      mcpServers: [],
      skills: [],
      chats: {},
      loadProjects: mockLoadProjects,
      loadChats: vi.fn(),
    });
  });

  it("calls notFound immediately when id is 'new'", () => {
    mockUseParams.mockReturnValue({ id: "new" });
    expect(() => render(<ProjectPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("settles to notFound on empty store after 1 refresh (no infinite skeleton)", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockUseParams.mockReturnValue({ id: "missing-proj" });
    useAppStore.setState({ projects: [] });

    render(
      <TestErrorBoundary>
        <ProjectPage />
      </TestErrorBoundary>,
    );

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockLoadProjects).toHaveBeenCalledTimes(1);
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
    useAppStore.setState({ projects: [] });
    mockLoadProjects.mockImplementationOnce(async () => {
      useAppStore.setState({
        projects: [{ ...PROJECT, id: "unseen-a", name: "Project A" }],
      });
      return true;
    });

    const { rerender } = render(
      <TestErrorBoundary>
        <ProjectPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadProjects).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Project A")).toBeInTheDocument();
    });

    mockUseParams.mockReturnValue({ id: "unseen-b" });
    rerender(
      <TestErrorBoundary>
        <ProjectPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockLoadProjects).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("shows error toast and stays on page when deleteProject returns ok: false", async () => {
    const user = userEvent.setup();
    mockDeleteProject.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    });

    const { listChats } = await import("@/actions/chats/list-chats");
    vi.mocked(listChats).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "fail" },
    } as any);

    render(<ProjectPage />);

    await user.click(screen.getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete project");
    });
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockLoadProjects).not.toHaveBeenCalled();
  });

  it("handles delete ok, delete catch, New Chat, chat search, and config tabs", async () => {
    const user = userEvent.setup();
    currentProjectTab = "chats";
    useAppStore.setState({
      chats: {
        c1: {
          id: "c1",
          userId: "user-1",
          title: "Proj Chat",
          projectId: "proj-1",
          agentId: null,
          knowledgebaseId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      },
      agents: [
        {
          id: "ag-1",
          userId: "user-1",
          name: "Subagent One",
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
      skills: [
        {
          id: "sk-1",
          userId: "user-1",
          name: "skill-one",
          displayName: "Skill One",
          description: "Desc",
          content: "",
          files: [],
          enabled: true,
          projectIds: [],
          agentIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    const { rerender } = render(<ProjectPage />);

    await user.click(screen.getByRole("button", { name: /new chat/i }));
    expect(mockCreateChat).toHaveBeenCalledWith("New Chat", "proj-1");

    await user.type(screen.getByPlaceholderText(/search chats/i), "Proj");
    expect(screen.getByText("Proj Chat")).toBeInTheDocument();

    currentProjectTab = "settings";
    rerender(<ProjectPage />);
    await user.type(screen.getByDisplayValue("Test Project"), " 2");
    await user.type(screen.getByLabelText(/description/i), "Desc");

    currentProjectTab = "knowledge";
    rerender(<ProjectPage />);
    await user.click(screen.getByRole("button", { name: "select-kb" }));

    currentProjectTab = "prompt";
    rerender(<ProjectPage />);
    await user.click(screen.getByRole("button", { name: "change-gp" }));
    await user.click(screen.getByRole("button", { name: "change-pm" }));

    currentProjectTab = "tools";
    rerender(<ProjectPage />);

    currentProjectTab = "skills";
    rerender(<ProjectPage />);
    await user.click(screen.getByRole("button", { name: "mode-manual" }));
    await user.click(screen.getByRole("button", { name: "toggle-skill" }));
    await user.click(screen.getByRole("button", { name: "select-skills" }));

    currentProjectTab = "subagents";
    rerender(<ProjectPage />);
    await user.click(screen.getByRole("button", { name: "toggle-subagent" }));
    await user.click(screen.getByRole("button", { name: "toggle-subagent" }));

    currentProjectTab = "danger";
    rerender(<ProjectPage />);

    mockDeleteProject.mockRejectedValueOnce(new Error("boom"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await user.click(screen.getAllByRole("button", { name: /^delete$/i }).pop()!);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete project");
    });

    mockDeleteProject.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await user.click(screen.getAllByRole("button", { name: /^delete$/i }).pop()!);
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Project deleted");
      expect(mockPush).toHaveBeenCalledWith("/projects");
    });
  });
});
