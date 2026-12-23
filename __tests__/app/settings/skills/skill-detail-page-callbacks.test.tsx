import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "skill-1" }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: vi.fn(),
}));

let currentTab = "editor";
const mockSetTab = vi.fn();
const mockSetFile = vi.fn();

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({ withOptions: () => ({}) }),
  },
  useQueryState: (key: string) =>
    key === "file" ? ["SKILL.md", mockSetFile] : [currentTab, mockSetTab],
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/components/skill/skill-editor-tab", () => ({
  SkillEditorTab: (props: any) => (
    <div>
      <button type="button" onClick={props.onClearFileToMove}>
        clear-move
      </button>
      <button type="button" onClick={props.onClearFileToRename}>
        clear-rename
      </button>
    </div>
  ),
}));

vi.mock("@/components/skill/skill-scope-tab", () => ({
  SkillScopeTab: (props: any) => (
    <div>
      <button type="button" onClick={() => props.onProjectIdsChange(["p1"])}>
        set-projects
      </button>
      <button type="button" onClick={() => props.onAgentIdsChange(["a1"])}>
        set-agents
      </button>
    </div>
  ),
}));

import SkillDetailPage from "@/app/settings/skills/[id]/page";
import { useAppStore } from "@/lib/store/use-app-store";

describe("SkillDetailPage callbacks", () => {
  beforeEach(() => {
    useAppStore.setState({
      skills: [
        {
          id: "skill-1",
          userId: "user-1",
          name: "skill-1",
          displayName: "",
          description: "Desc",
          content: "Body",
          files: [{ path: "SKILL.md", content: "Body" }],
          enabled: true,
          projectIds: [],
          agentIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      projects: [],
      agents: [],
      loadSkills: vi.fn().mockResolvedValue(true),
    });
  });

  it("wires clear-move, clear-rename, projectIds, and agentIds callbacks", async () => {
    const user = userEvent.setup();
    currentTab = "editor";
    const { rerender } = render(<SkillDetailPage />);

    await user.click(screen.getByRole("button", { name: "clear-move" }));
    await user.click(screen.getByRole("button", { name: "clear-rename" }));

    currentTab = "scope";
    rerender(<SkillDetailPage />);
    await user.click(screen.getByRole("button", { name: "set-projects" }));
    await user.click(screen.getByRole("button", { name: "set-agents" }));
  });
});
