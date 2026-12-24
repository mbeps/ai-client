import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import SkillsPage from "@/app/settings/skills/page";
import type { Skill } from "@/types/skill/skill";

const { mockUseResourceHydration, mockStoreState } = vi.hoisted(() => ({
  mockUseResourceHydration: vi.fn(() => ({
    isLoading: false,
    loadingResources: [] as string[],
  })),
  mockStoreState: {
    skills: [] as Skill[],
    projects: [{ id: "proj-1", name: "Alpha Project" }],
    agents: [{ id: "asst-1", name: "Beta Assistant" }],
    loadError: null as string | null,
  },
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: mockUseResourceHydration,
}));

const mockSkills: Skill[] = [
  {
    id: "skill-3",
    userId: "user-1",
    name: "writing-plans",
    displayName: "Writing Plans",
    description: "Write structured plans",
    content: "content",
    files: [],
    enabled: false,
    projectIds: ["proj-1"],
    assistantIds: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-03-01"), // Most recently updated
  },
  {
    id: "skill-1",
    userId: "user-1",
    name: "brainstorming",
    displayName: "Brainstorming",
    description: "Brainstorm solutions",
    content: "content",
    files: [],
    enabled: true,
    projectIds: [],
    assistantIds: undefined as unknown as string[],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"), // Oldest
  },
  {
    id: "skill-2",
    userId: "user-1",
    name: "karpathy-guidelines",
    displayName: "Karpathy Guidelines",
    description: "Engineering rules",
    content: "content",
    files: [],
    enabled: false,
    projectIds: [],
    agentIds: ["asst-1"],
    assistantIds: [],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-02-01"), // Middle
  },
];

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (state: any) => any) => selector(mockStoreState),
}));

describe("SkillsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.skills = mockSkills;
    mockUseResourceHydration.mockReturnValue({
      isLoading: false,
      loadingResources: [],
    });
  });

  it("hydrates skills, projects, and agents and renders hydrated entity names in alphabetical order", () => {
    const { container } = render(<SkillsPage />);

    expect(screen.getByText("Agent Skills")).toBeInTheDocument();
    expect(mockUseResourceHydration).toHaveBeenCalledWith([
      "skills",
      "projects",
      "agents",
    ]);

    expect(screen.getByText("Project: Alpha Project")).toBeInTheDocument();
    expect(screen.getByText("Agent: Beta Assistant")).toBeInTheDocument();

    const skillHeadings = container.querySelectorAll("h3");
    const names = Array.from(skillHeadings).map((h) => h.textContent);

    expect(names).toEqual([
      "Brainstorming",
      "Karpathy Guidelines",
      "Writing Plans",
    ]);
  });

  it("renders skeleton only when hydrating and skills array is empty", () => {
    mockStoreState.skills = [];
    mockUseResourceHydration.mockReturnValue({
      isLoading: true,
      loadingResources: ["skills"],
    });

    const { rerender } = render(<SkillsPage />);
    expect(screen.getByTestId("resource-list-skeleton")).toBeInTheDocument();

    mockStoreState.skills = mockSkills;
    rerender(<SkillsPage />);
    expect(
      screen.queryByTestId("resource-list-skeleton"),
    ).not.toBeInTheDocument();
  });

  it("filters skills by search query and scope filter buttons", async () => {
    const user = userEvent.setup();
    render(<SkillsPage />);

    const searchInput = screen.getByPlaceholderText(
      "Search skills by name, slug, description...",
    );
    await user.type(searchInput, "Engineering");
    expect(screen.getByText("Karpathy Guidelines")).toBeInTheDocument();
    expect(screen.queryByText("Brainstorming")).not.toBeInTheDocument();
    await user.clear(searchInput);

    const globalFilterBtn = screen.getByRole("button", { name: "Global" });
    await user.click(globalFilterBtn);

    expect(screen.getByText("Brainstorming")).toBeInTheDocument();
    expect(screen.queryByText("Karpathy Guidelines")).not.toBeInTheDocument();
    expect(screen.queryByText("Writing Plans")).not.toBeInTheDocument();

    const projectsFilterBtn = screen.getByRole("button", { name: "Projects" });
    await user.click(projectsFilterBtn);

    expect(screen.getByText("Writing Plans")).toBeInTheDocument();
    expect(screen.queryByText("Brainstorming")).not.toBeInTheDocument();

    const assistantsFilterBtn = screen.getByRole("button", { name: "Agents" });
    await user.click(assistantsFilterBtn);

    expect(screen.getByText("Karpathy Guidelines")).toBeInTheDocument();
    expect(screen.queryByText("Brainstorming")).not.toBeInTheDocument();

    const allFilterBtn = screen.getByRole("button", { name: "All" });
    await user.click(allFilterBtn);

    expect(screen.getByText("Brainstorming")).toBeInTheDocument();
    expect(screen.getByText("Karpathy Guidelines")).toBeInTheDocument();
    expect(screen.getByText("Writing Plans")).toBeInTheDocument();
  });
});

