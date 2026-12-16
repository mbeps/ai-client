"use client";

import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  onSave,
  isSaving = false,
  saveLabel = "Save Details",
}: ProjectSettingsTabProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Project Details</h3>
        <p className="text-muted-foreground text-sm">
          Manage the project name and description.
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
