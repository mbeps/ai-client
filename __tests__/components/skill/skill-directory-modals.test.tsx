import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockToastError, mockToastSuccess } = vi.hoisted(() => ({
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    success: mockToastSuccess,
  },
}));

import { SkillDirectoryModals } from "@/components/skill/skill-directory-modals";

describe("SkillDirectoryModals", () => {
  const defaultProps = {
    files: [],
    emptyFolders: [],
    fileDialogOpen: false,
    onCloseFileDialog: vi.fn(),
    targetFileParent: "",
    onCreateFile: vi.fn(),
    folderDialogOpen: false,
    onCloseFolderDialog: vi.fn(),
    targetFolderParent: "",
    onCreateFolder: vi.fn(),
    renameFileDialogOpen: false,
    onCloseRenameFileDialog: vi.fn(),
    fileToRename: "test.md",
    onRenameFile: vi.fn(),
    renameFolderDialogOpen: false,
    onCloseRenameFolderDialog: vi.fn(),
    folderToRename: "docs",
    onRenameFolder: vi.fn(),
    deleteFolderDialogOpen: false,
    onCloseDeleteFolderDialog: vi.fn(),
    folderToDelete: "docs",
    onDeleteFolder: vi.fn(),
    moveFileDialogOpen: false,
    onCloseMoveFileDialog: vi.fn(),
    fileToMove: "test.md",
    onMoveFile: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Create File dialog with Cancel and Create File buttons", () => {
    render(<SkillDirectoryModals {...defaultProps} fileDialogOpen={true} />);

    expect(screen.getByRole("heading", { name: "New File" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create file/i })).toBeInTheDocument();
  });

  it("renders Create Folder dialog with Cancel and Create Folder buttons", () => {
    render(<SkillDirectoryModals {...defaultProps} folderDialogOpen={true} />);

    expect(screen.getByRole("heading", { name: "New Folder" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create folder/i })).toBeInTheDocument();
  });

  it("renders Delete Folder dialog via DeleteConfirmDialog", () => {
    render(
      <SkillDirectoryModals
        {...defaultProps}
        deleteFolderDialogOpen={true}
        folderToDelete="scripts"
      />,
    );

    expect(
      screen.getByText('Delete Folder "scripts"?'),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete folder/i })).toBeInTheDocument();
  });

  it("renders Move File dialog with Cancel and Move File buttons", () => {
    render(<SkillDirectoryModals {...defaultProps} moveFileDialogOpen={true} />);

    expect(screen.getByRole("heading", { name: "Move File" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /move file/i })).toBeInTheDocument();
  });

  it("resets Rename File input when fileToRename changes and modal reopens", () => {
    const { rerender } = render(
      <SkillDirectoryModals
        {...defaultProps}
        renameFileDialogOpen={true}
        fileToRename="first.md"
      />,
    );
    expect(screen.getByDisplayValue("first.md")).toBeInTheDocument();

    rerender(
      <SkillDirectoryModals
        {...defaultProps}
        renameFileDialogOpen={false}
        fileToRename="first.md"
      />,
    );
    rerender(
      <SkillDirectoryModals
        {...defaultProps}
        renameFileDialogOpen={true}
        fileToRename="second.md"
      />,
    );
    expect(screen.getByDisplayValue("second.md")).toBeInTheDocument();
  });

  it("only closes Move File dialog when onMoveFile does not return false", () => {
    const onCloseMoveFileDialog = vi.fn();
    const onMoveFile = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);

    render(
      <SkillDirectoryModals
        {...defaultProps}
        moveFileDialogOpen={true}
        onCloseMoveFileDialog={onCloseMoveFileDialog}
        onMoveFile={onMoveFile}
      />,
    );

    const moveBtn = screen.getByRole("button", { name: /move file/i });
    fireEvent.click(moveBtn);
    expect(onMoveFile).toHaveBeenCalledTimes(1);
    expect(onCloseMoveFileDialog).not.toHaveBeenCalled();

    fireEvent.click(moveBtn);
    expect(onMoveFile).toHaveBeenCalledTimes(2);
    expect(onCloseMoveFileDialog).toHaveBeenCalledTimes(1);
  });

  it("validates Create File against blank, traversal, backslash, depth > 5, SKILL.md, and collisions", () => {
    const onCreateFile = vi.fn();
    const onCloseFileDialog = vi.fn();

    render(
      <SkillDirectoryModals
        {...defaultProps}
        files={[
          { path: "references/guide.md", content: "g" },
          { path: "notes.md", content: "n" },
        ]}
        emptyFolders={["empty-dir"]}
        fileDialogOpen={true}
        onCreateFile={onCreateFile}
        onCloseFileDialog={onCloseFileDialog}
      />,
    );

    const input = screen.getByPlaceholderText("guide.md or script.py");
    const createBtn = screen.getByRole("button", { name: /create file/i });

    const invalidInputs = [
      "   ",
      "../secret.md",
      "a\\b.md",
      "a/b/c/d/e/f.md",
      "SKILL.md",
      "skill.md",
      "references/GUIDE.md",
      "references",
      "notes.md/sub.md",
      "empty-dir",
    ];

    for (const val of invalidInputs) {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.click(createBtn);
      expect(mockToastError).toHaveBeenCalled();
      expect(onCreateFile).not.toHaveBeenCalled();
      mockToastError.mockClear();
    }

    fireEvent.change(input, { target: { value: "valid.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreateFile).toHaveBeenCalledWith("valid.md", "# valid.md\n\n");
    expect(onCloseFileDialog).toHaveBeenCalled();
  });

  it("validates Create Folder against blank, traversal, backslash, depth >= 5, reserved, and file collisions", () => {
    const onCreateFolder = vi.fn();
    const onCloseFolderDialog = vi.fn();

    render(
      <SkillDirectoryModals
        {...defaultProps}
        files={[{ path: "docs/notes.md", content: "n" }]}
        folderDialogOpen={true}
        targetFolderParent="docs"
        onCreateFolder={onCreateFolder}
        onCloseFolderDialog={onCloseFolderDialog}
      />,
    );

    const input = screen.getByPlaceholderText(
      "references, scripts, or assets",
    );
    const createBtn = screen.getByRole("button", { name: /create folder/i });

    for (const val of ["", "../bad", "a\\b", "a/b/c/d", "__MACOSX", "SKILL.md", "notes.md"]) {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.click(createBtn);
      expect(mockToastError).toHaveBeenCalled();
      expect(onCreateFolder).not.toHaveBeenCalled();
      mockToastError.mockClear();
    }

    fireEvent.change(input, { target: { value: "sub" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCloseFolderDialog).toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreateFolder).toHaveBeenCalledWith("docs/sub");
  });

  it("rejects blank Rename File instead of falling back to fileToRename, and rejects invalid/colliding paths", () => {
    const onRenameFile = vi.fn();
    const onCloseRenameFileDialog = vi.fn();

    render(
      <SkillDirectoryModals
        {...defaultProps}
        files={[
          { path: "test.md", content: "t" },
          { path: "other.md", content: "o" },
          { path: "docs/a.md", content: "a" },
        ]}
        emptyFolders={["empty"]}
        renameFileDialogOpen={true}
        fileToRename="test.md"
        onRenameFile={onRenameFile}
        onCloseRenameFileDialog={onCloseRenameFileDialog}
      />,
    );

    const input = screen.getByDisplayValue("test.md");
    const renameBtn = screen.getByRole("button", { name: /^rename$/i });

    for (const val of [
      "",
      "   ",
      "../evil.md",
      "a/b/c/d/e/f.md",
      "SKILL.md",
      "OTHER.md",
      "docs",
      "empty",
    ]) {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.click(renameBtn);
      expect(mockToastError).toHaveBeenCalled();
      expect(onRenameFile).not.toHaveBeenCalled();
      mockToastError.mockClear();
    }

    fireEvent.change(input, { target: { value: "renamed.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRenameFile).toHaveBeenCalledWith("test.md", "renamed.md");
    expect(onCloseRenameFileDialog).toHaveBeenCalled();
  });

  it("rejects blank Rename Folder, self-nesting, depth overflow, and colliding folder renames", () => {
    const onRenameFolder = vi.fn();
    const onCloseRenameFolderDialog = vi.fn();

    render(
      <SkillDirectoryModals
        {...defaultProps}
        files={[
          { path: "docs/sub/file.md", content: "f" },
          { path: "existing/sub/file.md", content: "e" },
          { path: "plain-file.md", content: "p" },
        ]}
        emptyFolders={["empty-target"]}
        renameFolderDialogOpen={true}
        folderToRename="docs"
        onRenameFolder={onRenameFolder}
        onCloseRenameFolderDialog={onCloseRenameFolderDialog}
      />,
    );

    const input = screen.getByDisplayValue("docs");
    const renameBtn = screen.getByRole("button", { name: /rename folder/i });

    for (const val of [
      "",
      "   ",
      "../evil",
      "a\\b",
      "docs/nested",
      "a/b/c/d",
      "existing",
      "plain-file.md",
      "empty-target",
    ]) {
      fireEvent.change(input, { target: { value: val } });
      fireEvent.click(renameBtn);
      expect(mockToastError).toHaveBeenCalled();
      expect(onRenameFolder).not.toHaveBeenCalled();
      mockToastError.mockClear();
    }

    fireEvent.change(input, { target: { value: "docs" } });
    fireEvent.click(renameBtn);
    expect(onRenameFolder).toHaveBeenCalledWith("docs", "docs");

    fireEvent.change(input, { target: { value: "guides" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCloseRenameFolderDialog).toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRenameFolder).toHaveBeenCalledWith("docs", "guides");
  });

  it("validates Create File with targetFileParent and omits optional emptyFolders", () => {
    const onCreateFile = vi.fn();
    render(
      <SkillDirectoryModals
        {...defaultProps}
        emptyFolders={undefined}
        targetFileParent="docs"
        fileDialogOpen={true}
        onCreateFile={onCreateFile}
      />,
    );

    const input = screen.getByPlaceholderText("guide.md or script.py");
    fireEvent.change(input, { target: { value: "nested.md" } });
    fireEvent.click(screen.getByRole("button", { name: /create file/i }));
    expect(onCreateFile).toHaveBeenCalledWith("docs/nested.md", "# docs/nested.md\n\n");
  });

  it("validates Create Folder with empty cleaned path at root", () => {
    const onCreateFolder = vi.fn();
    render(
      <SkillDirectoryModals
        {...defaultProps}
        targetFolderParent=""
        folderDialogOpen={true}
        onCreateFolder={onCreateFolder}
      />,
    );

    const input = screen.getByPlaceholderText("references, scripts, or assets");
    fireEvent.change(input, { target: { value: "///" } });
    fireEvent.click(screen.getByRole("button", { name: /create folder/i }));
    expect(mockToastError).toHaveBeenCalledWith("Folder name is required");
    expect(onCreateFolder).not.toHaveBeenCalled();
  });

  it("handles Move File quick buttons, input change, root move, non-Error throw, Delete Folder confirm, and Close button", () => {
    const onMoveFile = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("Boom");
      })
      .mockImplementationOnce(() => {
        throw "non-error";
      })
      .mockReturnValueOnce(true);
    const onDeleteFolder = vi.fn();
    const onCloseFileDialog = vi.fn();
    const onCloseRenameFileDialog = vi.fn();
    const onCloseMoveFileDialog = vi.fn();

    const { rerender } = render(
      <SkillDirectoryModals
        {...defaultProps}
        emptyFolders={undefined}
        files={[{ path: "references/guide.md", content: "g" }]}
        fileDialogOpen={true}
        onCloseFileDialog={onCloseFileDialog}
      />,
    );

    const fileInput = screen.getByPlaceholderText("guide.md or script.py");
    fireEvent.keyDown(fileInput, { key: "a" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCloseFileDialog).toHaveBeenCalled();

    rerender(
      <SkillDirectoryModals
        {...defaultProps}
        files={[{ path: "references/guide.md", content: "g" }]}
        moveFileDialogOpen={true}
        onCloseMoveFileDialog={onCloseMoveFileDialog}
        fileToMove="test.md"
        onMoveFile={onMoveFile}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "references/" }));
    const moveInput = screen.getByPlaceholderText("e.g. references, scripts/utils");
    fireEvent.change(moveInput, { target: { value: "custom" } });
    fireEvent.keyDown(moveInput, { key: "a" });
    fireEvent.keyDown(moveInput, { key: "Enter" });
    expect(mockToastError).toHaveBeenCalledWith("Boom");

    fireEvent.click(screen.getByRole("button", { name: "Root (/)" }));
    fireEvent.keyDown(moveInput, { key: "Enter" });
    expect(mockToastError).toHaveBeenCalledWith("Failed to move file");

    fireEvent.click(screen.getByRole("button", { name: "references/" }));
    fireEvent.keyDown(moveInput, { key: "Enter" });
    expect(mockToastSuccess).toHaveBeenCalledWith('Moved "test.md" to "references/"');

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCloseMoveFileDialog).toHaveBeenCalled();

    rerender(
      <SkillDirectoryModals
        {...defaultProps}
        emptyFolders={undefined}
        renameFileDialogOpen={true}
        onCloseRenameFileDialog={onCloseRenameFileDialog}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^rename$/i }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCloseRenameFileDialog).toHaveBeenCalled();

    rerender(
      <SkillDirectoryModals
        {...defaultProps}
        files={[{ path: "scripts/a.sh", content: "a" }]}
        deleteFolderDialogOpen={true}
        folderToDelete="scripts"
        onDeleteFolder={onDeleteFolder}
      />,
    );

    expect(
      screen.getByText(/1 contained file\(s\)/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /delete folder/i }));
    expect(onDeleteFolder).toHaveBeenCalledWith("scripts");
  });
});
