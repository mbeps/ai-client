import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SkillScopeSelector } from "@/components/skill/skill-scope-selector";
import { useAppStore } from "@/lib/store/use-app-store";

describe("SkillScopeSelector", () => {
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

  beforeEach(() => {
    useAppStore.setState({
      projects: mockProjects,
      agents: mockAssistants,
    });
  });

  it("renders with global scope active by default", () => {
    render(
      <SkillScopeSelector
        projectIds={[]}
        agentIds={[]}
        onProjectIdsChange={vi.fn()}
        onAgentIdsChange={vi.fn()}
      />,
    );

    const globalRadio = screen.getByRole("radio", { name: /global/i });
    expect(globalRadio).toBeInTheDocument();
    expect(globalRadio).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByText("Control where this resource can be invoked."),
    ).toBeInTheDocument();
  });

  it("calls onProjectIdsChange and onAgentIdsChange when cleared", async () => {
    const user = userEvent.setup();
    const onProjectIdsChange = vi.fn();
    const onAgentIdsChange = vi.fn();

    render(
      <SkillScopeSelector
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
    render(
      <SkillScopeSelector
        projectIds={["proj-1"]}
        agentIds={[]}
        onProjectIdsChange={vi.fn()}
        onAgentIdsChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Alpha Project")).toBeInTheDocument();
  });

  it("renders selected assistant badge when agentIds is populated", () => {
    render(
      <SkillScopeSelector
        projectIds={[]}
        agentIds={["asst-1"]}
        onProjectIdsChange={vi.fn()}
        onAgentIdsChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Beta Assistant")).toBeInTheDocument();
  });
});
