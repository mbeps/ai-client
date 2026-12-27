import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SkillEditorTab } from "@/components/skill/skill-editor-tab";

// Mock MarkdownTabEditor
vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (val: string) => void;
  }) => (
    <textarea
      aria-label="mock-markdown-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

describe("SkillEditorTab", () => {
  const defaultProps = {
    files: [{ path: "references/guide.md", content: "Guide content" }],
    selectedFilePath: "SKILL.md",
    onSelectFile: vi.fn(),
    activeContent: "# Main instructions",
    onChangeContent: vi.fn(),
    onCreateFile: vi.fn(),
    onCreateFolder: vi.fn(),
    onRenameFile: vi.fn(),
    onDeleteFile: vi.fn(),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onMoveFile: vi.fn(),
    isSkillMd: true,
    onSave: vi.fn(),
    isSaving: false,
  };

  it("renders editor header, top directory picker, and file editor", () => {
    render(<SkillEditorTab {...defaultProps} />);

    expect(screen.getByText("Editor")).toBeInTheDocument();
    expect(screen.getByText("Directory")).toBeInTheDocument();
    expect(screen.getAllByText("SKILL.md").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Primary Instructions")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("# Main instructions"),
    ).toBeInTheDocument();
  });

  it("calls onSave when save button is clicked", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(<SkillEditorTab {...defaultProps} onSave={onSave} />);

    const saveButtons = screen.getAllByRole("button", {
      name: /save changes/i,
    });
    await user.click(saveButtons[0]);

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("wires Move, Rename, and Delete buttons on non-SKILL.md files to modal request callbacks without calling window.prompt", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt").mockImplementation(() => "hacked.md");
    const onRequestMoveFile = vi.fn();
    const onRequestRenameFile = vi.fn();
    const onRequestDeleteFile = vi.fn();

    render(
      <SkillEditorTab
        {...defaultProps}
        selectedFilePath="references/guide.md"
        activeContent="Guide content"
        isSkillMd={false}
        onRequestMoveFile={onRequestMoveFile}
        onRequestRenameFile={onRequestRenameFile}
        onRequestDeleteFile={onRequestDeleteFile}
      />,
    );

    await user.click(screen.getByRole("button", { name: /rename/i }));
    expect(promptSpy).not.toHaveBeenCalled();
    expect(onRequestRenameFile).toHaveBeenCalledWith("references/guide.md");

    await user.click(screen.getByRole("button", { name: /move/i }));
    expect(onRequestMoveFile).toHaveBeenCalledWith("references/guide.md");

    await user.click(screen.getByRole("button", { name: /delete/i }));
    expect(onRequestDeleteFile).toHaveBeenCalledWith("references/guide.md");

    promptSpy.mockRestore();
  });

  it("confirms or cancels file deletion through DeleteConfirmDialog", async () => {
    const user = userEvent.setup();
    const onDeleteFile = vi.fn();
    const onClearFileToDelete = vi.fn();

    render(
      <SkillEditorTab
        {...defaultProps}
        selectedFilePath="references/guide.md"
        activeContent="Guide content"
        isSkillMd={false}
        onDeleteFile={onDeleteFile}
        fileToDelete="references/guide.md"
        onClearFileToDelete={onClearFileToDelete}
      />,
    );

    expect(
      screen.getByText('Delete File "references/guide.md"?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This stages the file for deletion. Click Save Changes to apply.",
      ),
    ).toBeInTheDocument();
    expect(onClearFileToDelete).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /delete file/i }));
    expect(onDeleteFile).toHaveBeenCalledWith("references/guide.md");
  });
});
