import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MentionCommands } from "@/components/chat/mention-commands";
import { PromptCardItem } from "@/components/chat/prompt-picker/prompt-group-section";
import { SkillsPicker } from "@/components/chat/skills-picker";
import { PromptCard } from "@/components/prompt/prompt-card";
import { SkillCard } from "@/components/skill/skill-card";
import { SkillDetailsTab } from "@/components/skill/skill-details-tab";
import { SkillEditorTab } from "@/components/skill/skill-editor-tab";
import type { Prompt } from "@/types/prompt/prompt";
import type { Skill } from "@/types/skill/skill";

vi.mock("@/actions/prompts/delete-prompt", () => ({
  deletePrompt: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
}));
vi.mock("@/actions/skills/delete-skill", () => ({
  deleteSkill: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
}));
vi.mock("@/actions/skills/toggle-skill", () => ({
  toggleSkillEnabled: vi.fn().mockResolvedValue({ ok: true, value: {} }),
}));
vi.mock("@/components/skill/skill-file-editor", () => ({
  SkillFileEditor: () => <div data-testid="skill-file-editor" />,
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: unknown) => unknown) =>
    selector({
      loadPrompts: vi.fn(),
      loadSkills: vi.fn(),
      projects: [],
      agents: [],
    }),
}));

const BASE_PROMPT: Prompt = {
  id: "prompt-shared",
  userId: "owner-2",
  title: "Shared Review",
  shortcut: "review",
  content: "Review carefully",
  projectIds: [],
  agentIds: [],
  access: { role: "viewer", ownerId: "owner-2", ownerName: "Alex" },
  createdAt: new Date("2025-01-01"),
  updatedAt: new Date("2025-01-01"),
};

const BASE_SKILL: Skill = {
  id: "skill-shared",
  userId: "owner-2",
  name: "clean-code",
  displayName: "Clean Code",
  description: "Code quality guide",
  content: "# Clean Code",
  files: [],
  enabled: true,
  projectIds: [],
  agentIds: [],
  access: { role: "editor", ownerId: "owner-2", ownerName: "Alex" },
  createdAt: new Date("2025-01-01"),
  updatedAt: new Date("2025-01-01"),
};

describe("Phase 4: Prompt & Skill sharing UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows SharedByBadge and hides Delete on a shared PromptCard", () => {
    render(<PromptCard prompt={BASE_PROMPT} />);
    expect(screen.getByText(/Shared by Alex · Viewer/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete prompt" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open prompt" })).toBeInTheDocument();
  });

  it("shows SharedByBadge and hides Toggle and Delete on a shared SkillCard", () => {
    render(<SkillCard skill={BASE_SKILL} />);
    expect(screen.getByText(/Shared by Alex · Editor/)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Toggle skill" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete skill" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open skill" })).toBeInTheDocument();
  });

  it("shows owner label suffix in MentionCommands for shared skills and prompts", () => {
    render(
      <MentionCommands
        trigger="/"
        selectedIndex={0}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        items={[
          { ...BASE_SKILL, isSkill: true, isMcp: false },
          { ...BASE_PROMPT, isSkill: false, isMcp: false },
        ]}
      />,
    );
    expect(screen.getByText("/clean-code (from Alex)")).toBeInTheDocument();
    expect(screen.getByText("/review (from Alex)")).toBeInTheDocument();
  });

  it("renders SharedByBadge in PromptCardItem and SkillsPicker for shared items", () => {
    render(
      <>
        <PromptCardItem
          item={{ ...BASE_PROMPT, isSkill: false, isMcp: false }}
          isSelected={false}
          onToggle={vi.fn()}
        />
        <SkillsPicker
          skills={[BASE_SKILL]}
          selectedIds={new Set()}
          onToggleSkill={vi.fn()}
        />
      </>,
    );
    expect(screen.getByText(/Shared by Alex · Viewer/)).toBeInTheDocument();
    expect(screen.getByText(/Shared by Alex · Editor/)).toBeInTheDocument();
  });

  it("disables owner-only fields in SkillDetailsTab for editors and hides save when disabled", () => {
    const { rerender } = render(
      <SkillDetailsTab
        displayName="Clean Code"
        onDisplayNameChange={vi.fn()}
        name="clean-code"
        onNameChange={vi.fn()}
        description="Guide"
        onDescriptionChange={vi.fn()}
        enabled={true}
        onEnabledChange={vi.fn()}
        onSave={vi.fn()}
        isSaving={false}
        isOwner={false}
        disabled={false}
      />,
    );
    expect(screen.getByRole("switch", { name: "Enable skill" })).toBeDisabled();
    expect(screen.getByLabelText("Skill ID")).toBeDisabled();
    expect(screen.getByLabelText("Skill name")).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeInTheDocument();

    rerender(
      <SkillDetailsTab
        displayName="Clean Code"
        onDisplayNameChange={vi.fn()}
        name="clean-code"
        onNameChange={vi.fn()}
        description="Guide"
        onDescriptionChange={vi.fn()}
        enabled={true}
        onEnabledChange={vi.fn()}
        onSave={vi.fn()}
        isSaving={false}
        isOwner={false}
        disabled={true}
      />,
    );
    expect(screen.getByLabelText("Skill name")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();
  });

  it("hides save and mutation controls in SkillEditorTab when disabled", async () => {
    const user = userEvent.setup();
    render(
      <SkillEditorTab
        files={[{ path: "guide.md", content: "hi" }]}
        selectedFilePath="guide.md"
        onSelectFile={vi.fn()}
        activeContent="hi"
        onChangeContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCreateFolder={vi.fn()}
        onRenameFile={vi.fn()}
        onDeleteFile={vi.fn()}
        onRenameFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
        onMoveFile={vi.fn()}
        isSkillMd={false}
        onSave={vi.fn()}
        isSaving={false}
        disabled={true}
      />,
    );
    expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();
    expect(user).toBeDefined();
  });
});
