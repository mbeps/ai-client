import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDeleteSkill = vi.fn();
vi.mock("@/actions/skills/delete-skill", () => ({
  deleteSkill: (id: string) => mockDeleteSkill(id),
}));

const mockToggleSkillEnabled = vi.fn();
vi.mock("@/actions/skills/toggle-skill", () => ({
  toggleSkillEnabled: (id: string, enabled: boolean) =>
    mockToggleSkillEnabled(id, enabled),
}));

import { SkillCard } from "@/components/skill/skill-card";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Skill } from "@/types/skill/skill";

describe("SkillCard", () => {
  const mockProjects = [
    {
      id: "proj-1",
      name: "Alpha Project",
    },
  ];

  const mockAssistants = [
    {
      id: "asst-1",
      name: "Beta Assistant",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      projects: mockProjects as any,
      agents: mockAssistants as any,
      loadSkills: vi.fn(),
    });
  });

  const baseSkill: Skill = {
    id: "sk-1",
    userId: "u1",
    name: "test-skill",
    displayName: "Test Skill",
    description: "A skill for testing",
    content: "Instructions",
    files: [],
    enabled: true,
    projectIds: [],
    agentIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it("renders global badge when skill has no projectId or assistantId", () => {
    render(<SkillCard skill={baseSkill} />);

    expect(screen.getByText("Test Skill")).toBeInTheDocument();
    expect(screen.getByText("/test-skill")).toBeInTheDocument();
    expect(screen.getByText("Global")).toBeInTheDocument();
  });

  it("renders project badge when skill has projectId", () => {
    const projectSkill: Skill = {
      ...baseSkill,
      id: "sk-2",
      name: "project-skill",
      displayName: "Project Skill",
      projectIds: ["proj-1"],
      agentIds: [],
    };

    render(<SkillCard skill={projectSkill} />);

    expect(screen.getByText("Project Skill")).toBeInTheDocument();
    expect(screen.getByText("/project-skill")).toBeInTheDocument();
    expect(screen.getByText("Project: Alpha Project")).toBeInTheDocument();
  });

  it("renders assistant badge when skill has assistantId", () => {
    const assistantSkill: Skill = {
      ...baseSkill,
      id: "sk-3",
      name: "asst-skill",
      displayName: "Assistant Skill",
      projectIds: [],
      agentIds: ["asst-1"],
    };

    render(<SkillCard skill={assistantSkill} />);

    expect(screen.getByText("Assistant Skill")).toBeInTheDocument();
    expect(screen.getByText("Agent: Beta Assistant")).toBeInTheDocument();
  });

  it("renders multiple project and assistant badges when scoped to both", () => {
    const multiSkill: Skill = {
      ...baseSkill,
      id: "sk-4",
      name: "multi-skill",
      displayName: "Multi Skill",
      projectIds: ["proj-1", "proj-2"],
      agentIds: ["asst-1", "asst-2"],
    };

    render(<SkillCard skill={multiSkill} />);

    expect(screen.getByText("Multi Skill")).toBeInTheDocument();
    expect(screen.getByText("2 Proj, 2 Agent")).toBeInTheDocument();
  });

  it("toggles skill enabled state", async () => {
    const user = userEvent.setup();
    mockToggleSkillEnabled.mockResolvedValueOnce({ ok: true });

    render(<SkillCard skill={baseSkill} />);

    const toggle = screen.getByRole("switch", { name: /toggle skill/i });
    await user.click(toggle);

    await waitFor(() => {
      expect(mockToggleSkillEnabled).toHaveBeenCalledWith("sk-1", false);
    });
  });

  it("opens delete dialog and deletes skill", async () => {
    const user = userEvent.setup();
    mockDeleteSkill.mockResolvedValueOnce({ ok: true });

    render(<SkillCard skill={baseSkill} />);

    const deleteBtn = screen.getByLabelText("Delete skill");
    await user.click(deleteBtn);

    expect(
      screen.getByText(
        'Are you sure you want to delete "Test Skill"? This action cannot be undone.',
      ),
    ).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: /^delete$/i });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(mockDeleteSkill).toHaveBeenCalledWith("sk-1");
    });
  });

  it("renders multi-project, multi-agent, fallback names, file count badges, and disabled state", () => {
    const multiProjectSkill: Skill = {
      ...baseSkill,
      displayName: "",
      description: "",
      enabled: false,
      projectIds: ["proj-1", "proj-2"],
      agentIds: [],
      files: [{ path: "a.md", content: "A" }],
    };
    const { rerender } = render(<SkillCard skill={multiProjectSkill} />);
    expect(screen.getByText("test-skill")).toBeInTheDocument();
    expect(screen.getByText("2 Projects")).toBeInTheDocument();
    expect(screen.getByText("1 file")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /toggle skill/i })).not.toBeChecked();

    rerender(
      <SkillCard
        skill={{
          ...baseSkill,
          projectIds: [],
          agentIds: ["asst-1", "asst-2"],
          files: [
            { path: "a.md", content: "A" },
            { path: "b.md", content: "B" },
          ],
        }}
      />,
    );
    expect(screen.getByText("2 Agents")).toBeInTheDocument();
    expect(screen.getByText("2 files")).toBeInTheDocument();

    rerender(
      <SkillCard
        skill={{
          ...baseSkill,
          projectIds: ["unknown-proj"],
          agentIds: [],
        }}
      />,
    );
    expect(screen.getByText("Project: Project")).toBeInTheDocument();

    rerender(
      <SkillCard
        skill={{
          ...baseSkill,
          projectIds: [],
          agentIds: ["unknown-agent"],
        }}
      />,
    );
    expect(screen.getByText("Agent: Agent")).toBeInTheDocument();

    rerender(
      <SkillCard
        skill={{
          ...baseSkill,
          projectIds: undefined as unknown as string[],
          agentIds: undefined as unknown as string[],
        }}
      />,
    );
    expect(screen.getByText("Global")).toBeInTheDocument();
  });

  it("handles toggleSkillEnabled error results and thrown errors", async () => {
    const user = userEvent.setup();
    const disabledSkill = { ...baseSkill, enabled: false };

    mockToggleSkillEnabled.mockResolvedValueOnce({
      ok: false,
      error: { message: "Toggle failed" },
    });
    const { rerender } = render(<SkillCard skill={disabledSkill} />);
    await user.click(screen.getByRole("switch", { name: /toggle skill/i }));
    await waitFor(() => {
      expect(mockToggleSkillEnabled).toHaveBeenCalledWith("sk-1", true);
    });

    mockToggleSkillEnabled.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("switch", { name: /toggle skill/i }));

    mockToggleSkillEnabled.mockRejectedValueOnce(new Error("Boom"));
    await user.click(screen.getByRole("switch", { name: /toggle skill/i }));

    mockToggleSkillEnabled.mockRejectedValueOnce("raw-err");
    await user.click(screen.getByRole("switch", { name: /toggle skill/i }));

    mockToggleSkillEnabled.mockResolvedValueOnce({ ok: true });
    rerender(<SkillCard skill={disabledSkill} />);
    await user.click(screen.getByRole("switch", { name: /toggle skill/i }));
    await waitFor(() => {
      expect(mockToggleSkillEnabled).toHaveBeenCalledTimes(5);
    });
  });

  it("handles deleteSkill error results and thrown errors", async () => {
    const user = userEvent.setup();
    const skillNoDisplay = { ...baseSkill, displayName: "" };
    render(<SkillCard skill={skillNoDisplay} />);

    // !res.ok with message
    mockDeleteSkill.mockResolvedValueOnce({
      ok: false,
      error: { message: "Delete failed" },
    });
    await user.click(screen.getByLabelText("Delete skill"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(mockDeleteSkill).toHaveBeenCalledTimes(1));

    // !res.ok with empty message
    mockDeleteSkill.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByLabelText("Delete skill"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(mockDeleteSkill).toHaveBeenCalledTimes(2));

    // Error throw
    mockDeleteSkill.mockRejectedValueOnce(new Error("Delete boom"));
    await user.click(screen.getByLabelText("Delete skill"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(mockDeleteSkill).toHaveBeenCalledTimes(3));

    // non-Error throw
    mockDeleteSkill.mockRejectedValueOnce("non-error");
    await user.click(screen.getByLabelText("Delete skill"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(mockDeleteSkill).toHaveBeenCalledTimes(4));
  });
});
