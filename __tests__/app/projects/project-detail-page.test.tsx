import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/types/project/project";

const {
  mockDeleteProject,
  mockPush,
  mockRefresh,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockDeleteProject: vi.fn(),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  useParams: () => ({ id: "proj-1" }),
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({ withOptions: () => ({}) }),
  },
  useQueryState: () => ["danger", vi.fn()],
}));

vi.mock("@/actions/projects/delete-project", () => ({
  deleteProject: (...args: unknown[]) => mockDeleteProject(...args),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: vi.fn().mockResolvedValue({ ok: true, value: [] }),
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => ({ isLoading: false }),
}));

vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({ normalizedKnowledgebases: [] }),
}));

vi.mock("@/hooks/chat/use-create-chat", () => ({
  useCreateChat: () => vi.fn(),
}));

vi.mock("@/components/project/project-prompt-tab", () => ({
  ProjectPromptTab: () => <div />,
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

describe("ProjectPage deletion", () => {
  const mockLoadProjects = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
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

  it("shows error toast and stays on page when deleteProject returns ok: false", async () => {
    const user = userEvent.setup();
    mockDeleteProject.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "DB failed" },
    });

    render(<ProjectPage />);

    await user.click(screen.getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("DB failed");
    });
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockLoadProjects).not.toHaveBeenCalled();
  });
});
