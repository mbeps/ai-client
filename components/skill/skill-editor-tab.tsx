"use client";

import { Save } from "lucide-react";
import { SkillDirectoryPicker } from "@/components/skill/skill-directory-picker";
import { SkillFileEditor } from "@/components/skill/skill-file-editor";
import { Button } from "@/components/ui/button";
import { LoadingSwap } from "@/components/ui/loading-swap";
import type { SkillEditorTabProps } from "@/types/components/skill/skill-editor-tab";

/**
 * Skill editor tab component displaying the top-mounted directory picker
 * and the full-width markdown file editor for SKILL.md and bundled assets.
 *
 * @author Maruf Bepary
 */
export function SkillEditorTab({
  files,
  selectedFilePath,
  onSelectFile,
  activeContent,
  onChangeContent,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onRenameFolder,
  onDeleteFolder,
  onMoveFile,
  emptyFolders = [],
  fileToMove,
  onClearFileToMove,
  onRequestMoveFile,
  fileToRename,
  onClearFileToRename,
  onRequestRenameFile,
  fileToDelete,
  onClearFileToDelete,
  onRequestDeleteFile,
  isSkillMd,
  onSave,
  isSaving,
  disabled = false,
}: SkillEditorTabProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 max-md:flex-col max-md:items-start">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Editor</h3>
          <p className="text-muted-foreground text-sm">
            View and edit instructions in SKILL.md and manage bundled reference
            files.
          </p>
        </div>

        {!disabled && (
          <Button onClick={onSave} disabled={isSaving} size="sm">
            <LoadingSwap isLoading={isSaving}>
              <div className="flex items-center">
                <Save className="mr-2 h-4 w-4" />
                Save Changes
              </div>
            </LoadingSwap>
          </Button>
        )}
      </div>

      {/* Directory picker at the top */}
      <SkillDirectoryPicker
        files={files}
        selectedPath={selectedFilePath}
        onSelectFile={onSelectFile}
        onCreateFile={onCreateFile}
        onCreateFolder={onCreateFolder}
        onRenameFile={onRenameFile}
        onDeleteFile={onDeleteFile}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
        onMoveFile={onMoveFile}
        emptyFolders={emptyFolders}
        externalMoveFile={fileToMove}
        onClearExternalMoveFile={onClearFileToMove}
        externalRenameFile={fileToRename}
        onClearExternalRenameFile={onClearFileToRename}
        externalDeleteFile={fileToDelete}
        onClearExternalDeleteFile={onClearFileToDelete}
      />

      {/* Full-width file editor below directory picker */}
      <div className={disabled ? "pointer-events-none opacity-80" : ""}>
        <SkillFileEditor
          key={selectedFilePath}
          filePath={selectedFilePath}
          content={activeContent}
          onChangeContent={onChangeContent}
          onRename={
            !disabled && !isSkillMd && onRequestRenameFile
              ? () => onRequestRenameFile(selectedFilePath)
              : undefined
          }
          onMove={
            !disabled && !isSkillMd && onRequestMoveFile
              ? () => onRequestMoveFile(selectedFilePath)
              : undefined
          }
          onDelete={
            !disabled && !isSkillMd && onRequestDeleteFile
              ? () => onRequestDeleteFile(selectedFilePath)
              : undefined
          }
        />
      </div>

      {!disabled && (
        <div className="flex items-center gap-3 pt-2">
          <Button onClick={onSave} disabled={isSaving}>
            <LoadingSwap isLoading={isSaving}>
              <div className="flex items-center">
                <Save className="mr-2 h-4 w-4" />
                Save Changes
              </div>
            </LoadingSwap>
          </Button>
        </div>
      )}
    </div>
  );
}
