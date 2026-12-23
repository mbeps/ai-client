"use client";

import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

/**
 * Represents project settings tab props.
 *
 * @author Maruf Bepary
 */
export interface ProjectSettingsTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  memoryEnabled?: boolean;
  onMemoryEnabledChange?: (value: boolean) => void;
  autoSaveMemory?: boolean;
  onAutoSaveMemoryChange?: (value: boolean) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
}

/**
 * Settings editor tab for a Project.
 *
 * @author Maruf Bepary
 */
export function ProjectSettingsTab({
  name,
  onNameChange,
  description,
  onDescriptionChange,
  memoryEnabled = true,
  onMemoryEnabledChange,
  autoSaveMemory = true,
  onAutoSaveMemoryChange,
  onSave,
  isSaving = false,
  saveLabel = "Save Details",
}: ProjectSettingsTabProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Project Details</h3>
        <p className="text-muted-foreground text-sm">
          Manage the project name, description, and memory preferences.
        </p>
      </div>
      <div className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="project-name-input" className="text-sm font-medium">
            Project Name
          </label>
          <Input
            id="project-name-input"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Project name"
          />
        </div>
        <div className="space-y-2">
          <label
            htmlFor="project-description-input"
            className="text-sm font-medium"
          >
            Description
          </label>
          <Textarea
            id="project-description-input"
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder="Describe this project..."
            rows={3}
          />
        </div>

        {(onMemoryEnabledChange || onAutoSaveMemoryChange) && (
          <div className="space-y-4 rounded-lg border p-4">
            <div className="space-y-0.5">
              <h4 className="text-sm font-medium">Memory</h4>
              <p className="text-muted-foreground text-xs">
                Control how memories are read and saved for chats in this
                project.
              </p>
            </div>

            {onMemoryEnabledChange && (
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <label
                    htmlFor="project-memory-enabled"
                    className="text-sm font-medium"
                  >
                    Enable Memory
                  </label>
                  <p className="text-muted-foreground text-xs">
                    Include global and project memories in chats inside this
                    project.
                  </p>
                </div>
                <Switch
                  id="project-memory-enabled"
                  aria-label="Enable Memory"
                  checked={memoryEnabled}
                  onCheckedChange={onMemoryEnabledChange}
                  disabled={isSaving}
                />
              </div>
            )}

            {onAutoSaveMemoryChange && (
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <label
                    htmlFor="project-auto-save-memory"
                    className="text-sm font-medium"
                  >
                    Automatic Memory Saving
                  </label>
                  <p className="text-muted-foreground text-xs">
                    Allow the AI to save new memories using{" "}
                    <code className="font-mono">save_memory</code> during chats
                    in this project.
                  </p>
                </div>
                <Switch
                  id="project-auto-save-memory"
                  aria-label="Automatic Memory Saving"
                  checked={autoSaveMemory}
                  onCheckedChange={onAutoSaveMemoryChange}
                  disabled={isSaving || !memoryEnabled}
                />
              </div>
            )}
          </div>
        )}

        <Button onClick={onSave} disabled={isSaving || !name.trim()}>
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
