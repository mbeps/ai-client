import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SkillDirectoryTreeItem } from "@/components/skill/skill-directory-tree-item";
import type { SkillTreeNode } from "@/types/skill/skill-tree-node";

describe("SkillDirectoryTreeItem", () => {
  const baseCallbacks = {
    selectedPath: "SKILL.md",
    onSelect: vi.fn(),
    onNewFile: vi.fn(),
    onNewFolder: vi.fn(),
    onRenameFile: vi.fn(),
    onDeleteFile: vi.fn(),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onRequestMoveFile: vi.fn(),
    onMoveFile: vi.fn(),
  };

  it("stops dragOver and drop propagation on folder rows so root drop never fires", () => {
    const parentDragOver = vi.fn();
    const parentDrop = vi.fn();
    const onMoveFile = vi.fn();

    const folderNode: SkillTreeNode = {
      id: "folder:references",
      name: "references",
      path: "references",
      type: "folder",
      children: [
        {
          id: "file:references/guide.md",
          name: "guide.md",
          path: "references/guide.md",
          type: "file",
        },
      ],
    };

    render(
      <div onDragOver={parentDragOver} onDrop={parentDrop}>
        <SkillDirectoryTreeItem
          {...baseCallbacks}
          node={folderNode}
          onMoveFile={onMoveFile}
        />
      </div>,
    );

    const folderLabel = screen.getByText("references");
    const folderRow = folderLabel.closest("div");
    expect(folderRow).not.toBeNull();

    const dataTransfer = {
      getData: vi.fn(() => "guide.md"),
      setData: vi.fn(),
    };

    fireEvent.dragOver(folderRow!, { dataTransfer });
    expect(parentDragOver).not.toHaveBeenCalled();

    fireEvent.drop(folderRow!, { dataTransfer });
    expect(onMoveFile).toHaveBeenCalledTimes(1);
    expect(onMoveFile).toHaveBeenCalledWith("guide.md", "references");
    expect(parentDrop).not.toHaveBeenCalled();

    // Empty source does not trigger onMoveFile
    dataTransfer.getData.mockReturnValueOnce("");
    fireEvent.drop(folderRow!, { dataTransfer });
    expect(onMoveFile).toHaveBeenCalledTimes(1);

    fireEvent.dragLeave(folderRow!);
  });

  it("toggles folder open/closed and triggers folder dropdown actions", async () => {
    const user = userEvent.setup();
    const onNewFile = vi.fn();
    const onNewFolder = vi.fn();
    const onRenameFolder = vi.fn();
    const onDeleteFolder = vi.fn();

    const folderNode: SkillTreeNode = {
      id: "folder:scripts",
      name: "scripts",
      path: "scripts",
      type: "folder",
      children: [
        {
          id: "file:scripts/run.py",
          name: "run.py",
          path: "scripts/run.py",
          type: "file",
        },
      ],
    };

    const { container } = render(
      <SkillDirectoryTreeItem
        {...baseCallbacks}
        node={folderNode}
        onNewFile={onNewFile}
        onNewFolder={onNewFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
      />,
    );

    expect(screen.getByText("run.py")).toBeInTheDocument();

    // Collapse folder
    await user.click(screen.getByRole("button", { name: /scripts/i }));
    expect(screen.queryByText("run.py")).not.toBeInTheDocument();

    // Expand folder again
    await user.click(screen.getByRole("button", { name: /scripts/i }));
    expect(screen.getByText("run.py")).toBeInTheDocument();

    // Open folder dropdown menu (first menu trigger in folder row)
    const buttons = container.querySelectorAll("button");
    const folderMenuTrigger = buttons[1];
    await user.click(folderMenuTrigger);
    await user.click(screen.getByText("New File in Folder"));
    expect(onNewFile).toHaveBeenCalledWith("scripts");

    await user.click(folderMenuTrigger);
    await user.click(screen.getByText("New Subfolder"));
    expect(onNewFolder).toHaveBeenCalledWith("scripts");

    await user.click(folderMenuTrigger);
    await user.click(screen.getByText("Rename Folder"));
    expect(onRenameFolder).toHaveBeenCalledWith("scripts");

    await user.click(folderMenuTrigger);
    await user.click(screen.getByText("Delete Folder"));
    expect(onDeleteFolder).toHaveBeenCalledWith("scripts");
  });

  it("renders root SKILL.md with Main badge and no dropdown menu", () => {
    const rootNode: SkillTreeNode = {
      id: "file:SKILL.md",
      name: "SKILL.md",
      path: "SKILL.md",
      type: "file",
      isRootSkillMd: true,
    };

    const { container } = render(
      <SkillDirectoryTreeItem
        {...baseCallbacks}
        node={rootNode}
        selectedPath="SKILL.md"
      />,
    );

    expect(screen.getByText("SKILL.md")).toBeInTheDocument();
    expect(screen.getByText("Main")).toBeInTheDocument();
    expect(container.querySelectorAll("button")).toHaveLength(1);
  });

  it("renders non-root file icons, supports dragStart, selection, and file dropdown actions", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onRequestMoveFile = vi.fn();
    const onRenameFile = vi.fn();
    const onDeleteFile = vi.fn();

    const files: SkillTreeNode[] = [
      { id: "f1", name: "notes.txt", path: "notes.txt", type: "file" },
      { id: "f2", name: "index.ts", path: "index.ts", type: "file" },
      { id: "f3", name: "data.bin", path: "data.bin", type: "file" },
    ];

    const { container } = render(
      <>
        {files.map((node) => (
          <SkillDirectoryTreeItem
            key={node.id}
            {...baseCallbacks}
            node={node}
            selectedPath="index.ts"
            onSelect={onSelect}
            onRequestMoveFile={onRequestMoveFile}
            onRenameFile={onRenameFile}
            onDeleteFile={onDeleteFile}
          />
        ))}
      </>,
    );

    await user.click(screen.getByText("notes.txt"));
    expect(onSelect).toHaveBeenCalledWith("notes.txt");

    const fileRow = screen.getByText("notes.txt").closest("div");
    const setData = vi.fn();
    fireEvent.dragStart(fileRow!, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledWith("text/plain", "notes.txt");

    const buttons = container.querySelectorAll("button");
    // notes.txt menu trigger is button[1]
    const notesMenuTrigger = buttons[1];
    await user.click(notesMenuTrigger);
    await user.click(screen.getByText("Move to..."));
    expect(onRequestMoveFile).toHaveBeenCalledWith("notes.txt");

    await user.click(notesMenuTrigger);
    await user.click(screen.getByText("Rename"));
    expect(onRenameFile).toHaveBeenCalledWith("notes.txt");

    await user.click(notesMenuTrigger);
    await user.click(screen.getByText("Delete"));
    expect(onDeleteFile).toHaveBeenCalledWith("notes.txt");
  });

  it("exposes WAI-ARIA treeitem, aria-expanded, and aria-selected attributes", async () => {
    const user = userEvent.setup();
    const folderNode: SkillTreeNode = {
      id: "folder:docs",
      name: "docs",
      path: "docs",
      type: "folder",
      children: [
        {
          id: "file:docs/intro.md",
          name: "intro.md",
          path: "docs/intro.md",
          type: "file",
        },
      ],
    };

    render(
      <div role="tree" aria-label="Skill directory">
        <SkillDirectoryTreeItem
          {...baseCallbacks}
          node={folderNode}
          selectedPath="docs/intro.md"
        />
      </div>,
    );

    const treeItems = screen.getAllByRole("treeitem");
    expect(treeItems[0]).toHaveAttribute("aria-expanded", "true");
    expect(treeItems[1]).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("button", { name: /docs/i }));
    expect(treeItems[0]).toHaveAttribute("aria-expanded", "false");
  });
});
