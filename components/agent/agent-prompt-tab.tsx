"use client";

import { Loader2, Save } from "lucide-react";
import { MarkdownTabEditor } from "@/components/shared/markdown-tab-editor";
import { PromptShortcutsSection } from "@/components/shared/prompt-shortcuts-section";
import { Button } from "@/components/ui/button";
import { PROMPTS } from "@/config/prompts";

/**
 * Props for the AgentPromptTab component.
 */
export interface AgentPromptTabProps {
  agentId?: string;
  prompt: string;
  onPromptChange: (value: string) => void;
  subagentPrompt: string;
  onSubagentPromptChange: (value: string) => void;
  promptMode?: "all" | "none" | "specific";
  onPromptModeChange?: (mode: "all" | "none" | "specific") => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
}

/**
 * System persona, optional subagent worker instructions, and prompt shortcut controls for an Agent.
 */
export function AgentPromptTab({
  agentId,
  prompt,
  onPromptChange,
  subagentPrompt,
  onSubagentPromptChange,
  promptMode = "all",
  onPromptModeChange,
  selectedPromptIds = new Set(),
  onTogglePromptId,
  onSelectPromptIds,
  onSave,
  isSaving = false,
  saveLabel = "Save Changes",
  disabled = false,
}: AgentPromptTabProps) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">System Persona Prompt</h3>
          <p className="text-muted-foreground text-sm">
            Core persona and instructions used for direct chats and as base
            context when delegated to.
          </p>
        </div>
        <div
          className={disabled ? "pointer-events-none opacity-60" : undefined}
        >
          <MarkdownTabEditor
            value={prompt}
            onChange={onPromptChange}
            placeholder={
              PROMPTS.UI.EXAMPLES.ASSISTANT_SYSTEM_PROMPT_PLACEHOLDER_EDIT
            }
            minHeight="min-h-[240px]"
          />
        </div>
      </div>

      <div className="space-y-4 border-t pt-6">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">
            Subagent Worker Prompt (Optional)
          </h3>
          <p className="text-muted-foreground text-sm">
            Dedicated worker instructions appended only when this agent is
            invoked as a Layer-2 subagent via delegate_task.
          </p>
        </div>
        <div
          className={disabled ? "pointer-events-none opacity-60" : undefined}
        >
          <MarkdownTabEditor
            value={subagentPrompt}
            onChange={onSubagentPromptChange}
            placeholder="Optional constraints, output formatting, or scratchpad instructions for delegated subagent runs..."
            minHeight="min-h-[160px]"
          />
        </div>
      </div>

      <PromptShortcutsSection
        kind="agent"
        ownerId={agentId}
        promptMode={promptMode}
        onPromptModeChange={onPromptModeChange}
        selectedPromptIds={selectedPromptIds}
        onTogglePromptId={onTogglePromptId}
        onSelectPromptIds={onSelectPromptIds}
        disabled={disabled}
      />

      {!disabled && (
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
      )}
    </div>
  );
}
