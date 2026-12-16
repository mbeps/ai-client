import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SkillScopeTab } from "@/components/skill/skill-scope-tab";
import { useAppStore } from "@/lib/store/use-app-store";

describe("SkillScopeTab", () => {
  const mockProjects = [
    {
      id: "proj-1",
      userId: "u1",
      name: "Alpha Project",
      description: "Description",
      globalPrompt: "",
      tools: [],
      skillMode: "dynamic" as const,
      skillIds: [],
      promptMode: "all" as const,
      promptIds: [],
      knowledgebaseId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const mockAssistants = [
    {
      id: "asst-1",
      userId: "u1",
      name: "Beta Assistant",
      description: "Description",
      prompt: "",
      tools: [],
      skillMode: "dynamic" as const,
      skillIds: [],
      promptMode: "all" as const,
      promptIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const defaultProps = {
    projectIds: [],
    onProjectIdsChange: vi.fn(),
    agentIds: [],
    onAgentIdsChange: vi.fn(),
    onSave: vi.fn(),
    isSaving: false,
  };

  beforeEach(() => {
    useAppStore.setState({
      projects: mockProjects,
      agents: mockAssistants,
    });
  });

  it("renders scope header, global scope active by default, and save button", () => {
    render(<SkillScopeTab {...defaultProps} />);

    expect(screen.getByText("Scope & Visibility")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Control where this agent skill shortcut and tool can be invoked.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Control where this agent skill shortcut and tool can be invoked."),
    ).toBeInTheDocument();

    const globalRadio = screen.getByRole("radio", { name: /global/i });
    expect(globalRadio).toBeInTheDocument();
    expect(globalRadio).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /scoped/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /save changes/i }),
    ).toBeInTheDocument();
  });

  it("calls onSave when save button is clicked", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(<SkillScopeTab {...defaultProps} onSave={onSave} />);

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    await user.click(saveButton);

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("switches to scoped mode when scoped radio is clicked", async () => {
    const user = userEvent.setup();

    render(<SkillScopeTab {...defaultProps} />);

    const scopedRadio = screen.getByRole("radio", { name: /scoped/i });
    await user.click(scopedRadio);

    expect(scopedRadio).toHaveAttribute("aria-checked", "true");
  });

  it("calls onProjectIdsChange and onAgentIdsChange when cleared to global", async () => {
    const user = userEvent.setup();
    const onProjectIdsChange = vi.fn();
    const onAgentIdsChange = vi.fn();

    render(
      <SkillScopeTab
        {...defaultProps}
        projectIds={["proj-1"]}
        agentIds={["asst-1"]}
        onProjectIdsChange={onProjectIdsChange}
        onAgentIdsChange={onAgentIdsChange}
      />,
    );

    const globalRadio = screen.getByRole("radio", { name: /global/i });
    await user.click(globalRadio);

    expect(onProjectIdsChange).toHaveBeenCalledWith([]);
    expect(onAgentIdsChange).toHaveBeenCalledWith([]);
  });

  it("renders selected project badge when projectIds is populated", () => {
    render(<SkillScopeTab {...defaultProps} projectIds={["proj-1"]} />);

    expect(screen.getByText("Alpha Project")).toBeInTheDocument();
  });

  it("renders selected assistant badge when agentIds is populated", () => {
    render(<SkillScopeTab {...defaultProps} agentIds={["asst-1"]} />);

    expect(screen.getByText("Beta Assistant")).toBeInTheDocument();
  });
});
