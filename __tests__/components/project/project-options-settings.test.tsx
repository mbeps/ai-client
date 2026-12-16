import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectOptions } from "@/components/project/project-options";
import { ProjectSettingsTab } from "@/components/project/project-settings-tab";
import { promptFormSchema } from "@/components/prompt/prompt-form";
import type { Project } from "@/types/project/project";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: { loadProjects: () => void }) => unknown) =>
    selector({ loadProjects: vi.fn() }),
}));

vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({ handleApiError: vi.fn() }),
}));

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: () => <div data-testid="markdown-tab-editor" />,
}));

describe("ProjectOptions, ProjectSettingsTab & promptFormSchema", () => {
  it("shows dissociated-not-removed copy in ProjectOptions delete dialog", async () => {
    const user = userEvent.setup();
    const project: Project = {
      id: "proj-1",
      userId: "user-1",
      name: "Apollo",
      description: "",
      globalPrompt: "",
      tools: [],
      skillMode: "dynamic",
      skillIds: [],
      promptMode: "all",
      promptIds: [],
      knowledgebaseId: null,
      subagentIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    render(<ProjectOptions project={project} />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Delete Project"));

    expect(screen.getByText(/dissociated but not deleted/i)).toBeInTheDocument();
    expect(screen.queryByText(/remove all associated chats/i)).toBeNull();
  });

  it("associates ProjectSettingsTab labels with their controls via htmlFor", () => {
    render(
      <ProjectSettingsTab
        name="Apollo"
        onNameChange={vi.fn()}
        description="Core workspace"
        onDescriptionChange={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Project Name")).toHaveValue("Apollo");
    expect(screen.getByLabelText("Description")).toHaveValue("Core workspace");
  });

  it("enforces .max() bounds on promptFormSchema fields", () => {
    expect(
      promptFormSchema.safeParse({
        title: "t".repeat(101),
        shortcut: "valid",
        content: "Body",
        projectIds: [],
        assistantIds: [],
      }).success,
    ).toBe(false);

    expect(
      promptFormSchema.safeParse({
        title: "Valid",
        shortcut: "s".repeat(51),
        content: "Body",
        projectIds: [],
        assistantIds: [],
      }).success,
    ).toBe(false);

    expect(
      promptFormSchema.safeParse({
        title: "Valid",
        shortcut: "valid",
        content: "c".repeat(10_001),
        projectIds: [],
        assistantIds: [],
      }).success,
    ).toBe(false);
  });
});
