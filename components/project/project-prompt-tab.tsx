"use client";

import { Loader2, Save } from "lucide-react";
import { MarkdownTabEditor } from "@/components/shared/markdown-tab-editor";
import { PromptShortcutsSection } from "@/components/shared/prompt-shortcuts-section";
import { Button } from "@/components/ui/button";
import { PROMPTS } from "@/config/prompts";

/**
 * Represents project prompt tab props.
 *
 * @author Maruf Bepary
 */
export interface ProjectPromptTabProps {
  projectId?: string;
  globalPrompt: string;
  onGlobalPromptChange: (value: string) => void;
  promptMode?: "all" | "none" | "specific";
  onPromptModeChange?: (mode: "all" | "none" | "specific") => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
}

/**
 * Global system prompt editor and prompt controls tab for a Project.
 *
 * @author Maruf Bepary
 */
export function ProjectPromptTab({
  projectId,
  globalPrompt,
  onGlobalPromptChange,
  promptMode = "all",
  onPromptModeChange,
  selectedPromptIds = new Set(),
  onTogglePromptId,
  onSelectPromptIds,
  onSave,
  isSaving = false,
  saveLabel = "Save Changes",
}: ProjectPromptTabProps) {
  return (
    <div className="space-y-8">
      {/* 1. Global System Instructions */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Global System Prompt</h3>
          <p className="text-muted-foreground text-sm">
            Instructions injected as system prompts for all chats within this
            project.
          </p>
        </div>
        <MarkdownTabEditor
          value={globalPrompt}
          onChange={onGlobalPromptChange}
          placeholder={
            PROMPTS.UI.EXAMPLES.PROJECT_GLOBAL_PROMPT_PLACEHOLDER_EDIT
          }
          minHeight="min-h-[260px]"
        />
      </div>

      {/* 2. Global prompt controls + project-specific shortcuts */}
      <PromptShortcutsSection
        kind="project"
        ownerId={projectId}
        promptMode={promptMode}
        onPromptModeChange={onPromptModeChange}
        selectedPromptIds={selectedPromptIds}
        onTogglePromptId={onTogglePromptId}
        onSelectPromptIds={onSelectPromptIds}
      />

      {/* 3. Unified Save Button */}
      <div className="border-t pt-4">
        <Button onClick={onSave} disabled={isSaving}>
          {isSaving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
