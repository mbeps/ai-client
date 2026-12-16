import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SkillDirectoryPicker } from "@/components/skill/skill-directory-picker";
import type { SkillBundledFile } from "@/types/skill/skill";

const sampleFiles: SkillBundledFile[] = [
  { path: "references/guide.md", content: "Guide content" },
  { path: "scripts/run.sh", content: "#!/bin/bash" },
];

describe("SkillDirectoryPicker", () => {
  const defaultProps = {
    files: sampleFiles,
    selectedPath: "SKILL.md",
    onSelectFile: vi.fn(),
    onCreateFile: vi.fn(),
    onCreateFolder: vi.fn(),
    onRenameFile: vi.fn(),
    onDeleteFile: vi.fn(),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onMoveFile: vi.fn(),
  };

  it("is collapsed by default and shows accordion trigger with directory info", () => {
    render(<SkillDirectoryPicker {...defaultProps} />);

    const trigger = screen.getByRole("button", { name: /directory/i });
    expect(trigger).toBeInTheDocument();
    expect(screen.getByText("Directory")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("references")).not.toBeInTheDocument();
  });

  it("expands on clicking header and renders actions and tree items", async () => {
    const user = userEvent.setup();
    render(<SkillDirectoryPicker {...defaultProps} />);

    const trigger = screen.getByRole("button", { name: /directory/i });
    await user.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTitle("New File")).toBeInTheDocument();
    expect(screen.getByTitle("New Folder")).toBeInTheDocument();
    expect(screen.getByText("SKILL.md")).toBeInTheDocument();
    expect(screen.getByText("references")).toBeInTheDocument();
    expect(screen.getByText("guide.md")).toBeInTheDocument();
    expect(screen.getByText("scripts")).toBeInTheDocument();
    expect(screen.getByText("run.sh")).toBeInTheDocument();
  });

  it("calls onSelectFile when clicking a file node in expanded tree view", async () => {
    const user = userEvent.setup();
    const onSelectFile = vi.fn();

    render(
      <SkillDirectoryPicker {...defaultProps} onSelectFile={onSelectFile} />,
    );

    const trigger = screen.getByRole("button", { name: /directory/i });
    await user.click(trigger);

    const guideNode = screen.getByText("guide.md");
    await user.click(guideNode);

    expect(onSelectFile).toHaveBeenCalledWith("references/guide.md");
  });

  it("opens and closes New File and New Folder dialogs from toolbar actions", async () => {
    const user = userEvent.setup();
    render(<SkillDirectoryPicker {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /directory/i }));
    await user.click(screen.getByTitle("New File"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Create File")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByTitle("New Folder"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Create Folder")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("handles tree item folder and file modal actions", async () => {
    const user = userEvent.setup();
    render(<SkillDirectoryPicker {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /directory/i }));

    const tree = screen.getByRole("tree", { name: "Skill directory" });
    const menuTriggers = Array.from(
      tree.querySelectorAll('button[aria-haspopup="menu"]'),
    );
    const referencesMenuTrigger = menuTriggers[0] as HTMLButtonElement;
    const guideMenuTrigger = menuTriggers[1] as HTMLButtonElement;

    // Open folder dropdown for "references"
    await user.click(referencesMenuTrigger);
    await user.click(screen.getByText("New File in Folder"));
    expect(screen.getByText('Creating inside "references/"')).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    await user.click(referencesMenuTrigger);
    await user.click(screen.getByText("New Subfolder"));
    expect(
      screen.getByText('Creating subfolder inside "references/"'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    await user.click(referencesMenuTrigger);
    await user.click(screen.getByText("Rename Folder"));
    expect(
      screen.getByText("Updates path prefix for all files in this folder."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    await user.click(referencesMenuTrigger);
    await user.click(screen.getByText("Delete Folder"));
    expect(screen.getByText('Delete Folder "references"?')).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    // Open file dropdown for "guide.md"
    await user.click(guideMenuTrigger);
    await user.click(screen.getByText("Rename"));
    expect(screen.getByText("Rename File")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    await user.click(guideMenuTrigger);
    await user.click(screen.getByText("Move to..."));
    expect(
      screen.getByText('Select destination folder for "references/guide.md".'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));
  });

  it("opens move and rename dialogs from external props and invokes clear callbacks", () => {
    const onClearExternalMoveFile = vi.fn();
    const onClearExternalRenameFile = vi.fn();

    const { rerender } = render(
      <SkillDirectoryPicker
        {...defaultProps}
        externalMoveFile="references/guide.md"
        onClearExternalMoveFile={onClearExternalMoveFile}
      />,
    );

    expect(onClearExternalMoveFile).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText('Select destination folder for "references/guide.md".'),
    ).toBeInTheDocument();

    rerender(
      <SkillDirectoryPicker
        {...defaultProps}
        externalRenameFile="scripts/run.sh"
        onClearExternalRenameFile={onClearExternalRenameFile}
      />,
    );

    expect(onClearExternalRenameFile).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Update path for scripts/run.sh"),
    ).toBeInTheDocument();
  });

  it("handles dragOver and drop on the root tree container", async () => {
    const user = userEvent.setup();
    const onMoveFile = vi.fn();

    render(<SkillDirectoryPicker {...defaultProps} onMoveFile={onMoveFile} />);
    await user.click(screen.getByRole("button", { name: /directory/i }));

    const tree = screen.getByRole("tree", { name: "Skill directory" });
    const dataTransfer = {
      dropEffect: "none",
      getData: vi.fn().mockReturnValue("references/guide.md"),
    };

    fireEvent.dragOver(tree, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe("move");

    fireEvent.drop(tree, { dataTransfer });
    expect(onMoveFile).toHaveBeenCalledWith("references/guide.md", "");

    // Empty drag data does not call onMoveFile
    onMoveFile.mockClear();
    dataTransfer.getData.mockReturnValue("");
    fireEvent.drop(tree, { dataTransfer });
    expect(onMoveFile).not.toHaveBeenCalled();
  });
});
