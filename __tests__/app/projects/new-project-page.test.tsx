import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NewProjectPage from "@/app/(main)/projects/new/page";
import { ROUTES } from "@/config/routes";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

let currentTab = "settings";
const mockSetTab = vi.fn((newTab: string) => {
  currentTab = newTab;
});

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn((_key, _options) => [currentTab, mockSetTab]),
}));

const mockCreateProject = vi.fn();
vi.mock("@/actions/projects/create-project", () => ({
  createProject: (...args: any[]) => mockCreateProject(...args),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: any[]) => mockToastSuccess(...args),
    error: (...args: any[]) => mockToastError(...args),
  },
}));

const mockLoadProjects = vi.fn();
const mockHydration = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (state: any) => any) =>
    selector({
      mcpServers: [],
      skills: [],
      prompts: [],
      loadProjects: mockLoadProjects,
    }),
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: mockHydration,
}));

vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({ normalizedKnowledgebases: [] }),
}));

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (val: string) => void;
    placeholder?: string;
  }) => (
    <textarea
      aria-label="prompt-editor"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

vi.mock("@/components/shared/prompt-shortcuts-section", () => ({
  PromptShortcutsSection: ({ onPromptModeChange, onTogglePromptId, onSelectPromptIds }: {
    onPromptModeChange: (mode: "specific") => void;
    onTogglePromptId: (id: string) => void;
    onSelectPromptIds: (ids: Set<string>) => void;
  }) => (
    <>
      <button onClick={() => onPromptModeChange("specific")}>Use selected prompts</button>
      <button onClick={() => onSelectPromptIds(new Set(["p1"]))}>Select prompts</button>
      <button onClick={() => onTogglePromptId("p2")}>Toggle prompt</button>
    </>
  ),
}));
vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: ({ onSelect }: { onSelect: (ids: Set<string>) => void }) =>
    <button onClick={() => onSelect(new Set(["kb-1"]))}>Select base</button>,
}));
vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: ({ onToggleTool, onBulkSelect }: {
    onToggleTool: (id: string, name: string) => void;
    onBulkSelect: (id: string, names: string[], enabled: boolean) => void;
  }) => (
    <>
      <button onClick={() => onToggleTool("server", "read")}>Toggle read</button>
      <button onClick={() => onBulkSelect("server", ["list"], true)}>Add list</button>
    </>
  ),
}));
vi.mock("@/components/chat/skills-picker", () => ({
  SkillsPicker: ({ onToggleSkill, onSelectSkills }: {
    onToggleSkill: (id: string) => void;
    onSelectSkills: (ids: Set<string>) => void;
  }) => (
    <>
      <button onClick={() => onSelectSkills(new Set(["skill-1"]))}>Select skills</button>
      <button onClick={() => onToggleSkill("skill-2")}>Toggle skill</button>
    </>
  ),
}));

describe("NewProjectPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentTab = "settings";
    mockHydration.mockReturnValue({ isLoading: false });
  });

  it("renders page header and navigation back link", () => {
    render(<NewProjectPage />);

    expect(screen.getByText("New Project")).toBeInTheDocument();
    const backLink = screen.getByRole("link", { name: /back to projects/i });
    expect(backLink).toHaveAttribute("href", ROUTES.PROJECTS.path);
    const cancelLink = screen.getByRole("link", { name: /cancel/i });
    expect(cancelLink).toHaveAttribute("href", ROUTES.PROJECTS.path);
  });

  it("disables creation when the name is empty", () => {
    render(<NewProjectPage />);

    const createButtons = screen.getAllByRole("button", {
      name: /create project/i,
    });
    expect(createButtons[0]).toBeDisabled();
    expect(mockCreateProject).not.toHaveBeenCalled();
  });

  it("successfully creates project and redirects to detail page", async () => {
    const user = userEvent.setup();
    mockCreateProject.mockResolvedValueOnce({
      ok: true,
      value: { id: "proj-new-456", name: "Beta Project" },
    });

    render(<NewProjectPage />);

    const nameInput = screen.getByPlaceholderText("Project name");
    await user.type(nameInput, "Beta Project");

    const descInput = screen.getByPlaceholderText("Describe this project...");
    await user.type(descInput, "Beta workspace for testing");

    const createButtons = screen.getAllByRole("button", {
      name: /create project/i,
    });
    await user.click(createButtons[0]);

    await waitFor(() => {
      expect(mockCreateProject).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Beta Project",
          description: "Beta workspace for testing",
          skillMode: "dynamic",
          promptMode: "all",
          knowledgebaseId: null,
        }),
      );
    });

    expect(mockToastSuccess).toHaveBeenCalledWith("Project created");
    expect(mockLoadProjects).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.PROJECTS.detail("proj-new-456"));
  });

  it("displays server error toast when createProject fails", async () => {
    const user = userEvent.setup();
    mockCreateProject.mockResolvedValueOnce({
      ok: false,
      error: { message: "Failed to create project" },
    });

    render(<NewProjectPage />);

    const nameInput = screen.getByPlaceholderText("Project name");
    await user.type(nameInput, "Duplicate Project");

    const createButtons = screen.getAllByRole("button", {
      name: /create project/i,
    });
    await user.click(createButtons[0]);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to create project");
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("waits for its resource lists to hydrate before displaying the form", () => {
    mockHydration.mockReturnValue({ isLoading: true });
    render(<NewProjectPage />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(mockCreateProject).not.toHaveBeenCalled();
  });

  it("requires a name when saving from a configuration tab", async () => {
    currentTab = "prompt";
    const user = userEvent.setup();
    render(<NewProjectPage />);
    const buttons = screen.getAllByRole("button", { name: "Create Project" });
    await user.click(buttons[1]);
    expect(mockToastError).toHaveBeenCalledWith("Project name is required");
    expect(mockSetTab).toHaveBeenCalledWith("settings");
    expect(mockCreateProject).not.toHaveBeenCalled();
  });

  it("preserves options across tabs and submits the aggregate configuration", async () => {
    const user = userEvent.setup();
    mockCreateProject.mockResolvedValueOnce({ ok: true, value: { id: "created" } });
    const { rerender } = render(<NewProjectPage />);
    fireEvent.change(screen.getByLabelText("Project Name"), { target: { value: " Workspace " } });
    const openTab = async (name: string) => {
      await user.click(screen.getByRole("tab", { name }));
      rerender(<NewProjectPage />);
    };
    await openTab("Knowledge");
    await user.click(screen.getByRole("button", { name: "Select base" }));
    await openTab("Prompt");
    fireEvent.change(screen.getByRole("textbox", { name: "prompt-editor" }), { target: { value: " Review drafts " } });
    await user.click(screen.getByRole("button", { name: "Use selected prompts" }));
    await user.click(screen.getByRole("button", { name: "Select prompts" }));
    await user.click(screen.getByRole("button", { name: "Toggle prompt" }));
    await openTab("Tools");
    await user.click(screen.getByRole("button", { name: "Toggle read" }));
    await user.click(screen.getByRole("button", { name: "Add list" }));
    await openTab("Skills");
    await user.click(screen.getByText("Specific Skills"));
    await user.click(screen.getByRole("button", { name: "Select skills" }));
    await user.click(screen.getByRole("button", { name: "Toggle skill" }));
    await user.click(screen.getAllByRole("button", { name: "Create Project" })[0]);
    expect(mockCreateProject).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      name: "Workspace", description: undefined, globalPrompt: "Review drafts",
      knowledgebaseId: "kb-1", skillMode: "specific", skillIds: ["skill-1", "skill-2"],
      promptMode: "specific", promptIds: ["p1", "p2"],
      tools: expect.arrayContaining(["server:tool:read", "server:tool:list"]),
    }));
    expect(mockPush).toHaveBeenCalledWith(ROUTES.PROJECTS.detail("created"));
  });

  it.each([
    [{ ok: false, error: { message: "" } }, false, "Failed to create project"],
    [new Error("Connection interrupted"), true, "Connection interrupted"],
    ["connection interrupted", true, "Failed to create project"],
  ])("reports a failed create without losing the draft (%j)", async (response, rejected, expected) => {
    const user = userEvent.setup();
    if (rejected) mockCreateProject.mockRejectedValueOnce(response);
    else mockCreateProject.mockResolvedValueOnce(response);
    render(<NewProjectPage />);
    fireEvent.change(screen.getByLabelText("Project Name"), { target: { value: "Draft project" } });
    await user.click(screen.getAllByRole("button", { name: "Create Project" })[0]);
    expect(mockToastError).toHaveBeenCalledWith(expected);
    expect(screen.getByLabelText("Project Name")).toHaveValue("Draft project");
    expect(mockPush).not.toHaveBeenCalled();
  });
});
