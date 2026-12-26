"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { updateProject } from "@/actions/projects/update-project";
import { useAppStore } from "@/lib/store/use-app-store";
import { toggleSetItem } from "@/lib/toggle-set-item";
import { updateBulkToolSelection } from "@/lib/update-bulk-tool-selection";
import type { Project } from "@/types/project/project";
import type { SkillMode } from "@/types/schemas/skill/skill-config";

/**
 * Form state managed by {@link useProjectEditor}.
 */
type ProjectFormState = {
  name: string;
  description: string;
  globalPrompt: string;
  selectedTools: Set<string>;
  skillMode: SkillMode;
  selectedSkillIds: Set<string>;
  promptMode: "all" | "none" | "specific";
  selectedPromptIds: Set<string>;
  selectedSubagentIds: string[];
  memoryEnabled: boolean;
  autoSaveMemory: boolean;
  selectedKbId: string | null;
};

/**
 * Normalizes a nullable string field to an empty string when unset.
 */
function resolveStringField(val?: string | null): string {
  return val ? val : "";
}

/**
 * Converts a nullable string array into a {@link Set}, defaulting to empty.
 */
function resolveSetField(arr?: string[] | null): Set<string> {
  return new Set(arr ? arr : []);
}

/**
 * Builds initial {@link ProjectFormState} from an optional {@link Project}.
 */
function buildInitialProjectForm(project?: Project): ProjectFormState {
  if (!project) {
    return {
      name: "",
      description: "",
      globalPrompt: "",
      selectedTools: new Set<string>(),
      skillMode: "dynamic",
      selectedSkillIds: new Set<string>(),
      promptMode: "all",
      selectedPromptIds: new Set<string>(),
      selectedSubagentIds: [],
      memoryEnabled: true,
      autoSaveMemory: true,
      selectedKbId: null,
    };
  }

  return {
    name: project.name,
    description: resolveStringField(project.description),
    globalPrompt: resolveStringField(project.globalPrompt),
    selectedTools: resolveSetField(project.tools),
    skillMode: project.skillMode || "dynamic",
    selectedSkillIds: resolveSetField(project.skillIds),
    promptMode: project.promptMode || "all",
    selectedPromptIds: resolveSetField(project.promptIds),
    selectedSubagentIds: project.subagentIds ?? [],
    memoryEnabled: project.memoryEnabled ?? true,
    autoSaveMemory: project.autoSaveMemory ?? true,
    selectedKbId: project.knowledgebaseId || null,
  };
}

/**
 * Manages form state and section-level save handlers for an existing Project.
 * Preserves unsaved local edits across background store refreshes.
 */
export function useProjectEditor(projectId: string, project?: Project) {
  const router = useRouter();
  const loadProjects = useAppStore((state) => state.loadProjects);

  const [formState, setFormState] = useState<ProjectFormState>(() =>
    buildInitialProjectForm(project),
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingSkills, setSavingSkills] = useState(false);
  const [savingSubagents, setSavingSubagents] = useState(false);
  const [savingKb, setSavingKb] = useState(false);
  const isDirtyRef = useRef(false);
  const editVersionRef = useRef(0);
  const lastSyncedProjectIdRef = useRef<string | undefined>(project?.id);

  useEffect(() => {
    if (!project) return;
    if (lastSyncedProjectIdRef.current !== project.id) {
      lastSyncedProjectIdRef.current = project.id;
      isDirtyRef.current = false;
      setFormState(buildInitialProjectForm(project));
      return;
    }
    if (!isDirtyRef.current) {
      setFormState(buildInitialProjectForm(project));
    }
  }, [project]);

  const setForm: React.Dispatch<React.SetStateAction<ProjectFormState>> =
    useCallback((updater) => {
      isDirtyRef.current = true;
      editVersionRef.current += 1;
      setFormState(updater);
    }, []);

  const savePatch = async (
    setSaving: (saving: boolean) => void,
    patch: Parameters<typeof updateProject>[1],
    successMessage: string,
    errorMessage: string,
  ) => {
    const saveVersion = editVersionRef.current;
    setSaving(true);
    try {
      const res = await updateProject(projectId, patch);
      if (!res.ok) {
        toast.error(res.error.message || errorMessage);
        return;
      }
      if (editVersionRef.current === saveVersion) {
        isDirtyRef.current = false;
      }
      toast.success(successMessage);
      await loadProjects();
      router.refresh();
    } catch {
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSkills = () =>
    savePatch(
      setSavingSkills,
      {
        skillMode: formState.skillMode,
        skillIds: Array.from(formState.selectedSkillIds),
      },
      "Project skills saved",
      "Failed to save project skills",
    );

  const handleSaveSubagents = () =>
    savePatch(
      setSavingSubagents,
      { subagentIds: formState.selectedSubagentIds },
      "Project subagents saved",
      "Failed to save project subagents",
    );

  const handleSaveSettings = () => {
    const isOwner = (project?.access?.role ?? "owner") === "owner";
    return savePatch(
      setSavingSettings,
      {
        name: formState.name.trim(),
        description: formState.description.trim(),
        globalPrompt: formState.globalPrompt,
        memoryEnabled: formState.memoryEnabled,
        autoSaveMemory: formState.autoSaveMemory,
        ...(isOwner
          ? {
              tools: Array.from(formState.selectedTools),
              promptMode: formState.promptMode,
              promptIds: Array.from(formState.selectedPromptIds),
            }
          : {}),
      },
      "Project settings saved",
      "Failed to save project settings",
    );
  };

  const handleSaveKb = () =>
    savePatch(
      setSavingKb,
      { knowledgebaseId: formState.selectedKbId },
      "Knowledge base associated",
      "Failed to associate knowledge base",
    );

  const onToggleTool = (serverId: string, toolName: string) => {
    const toolId = `${serverId}:tool:${toolName}`;
    setForm((prev) => ({
      ...prev,
      selectedTools: toggleSetItem(prev.selectedTools, toolId),
    }));
  };

  const onBulkSelect = (
    serverId: string,
    toolNames: string[],
    enabled: boolean,
  ) => {
    setForm((prev) => ({
      ...prev,
      selectedTools: updateBulkToolSelection(
        prev.selectedTools,
        serverId,
        toolNames,
        enabled,
      ),
    }));
  };

  return {
    form: formState,
    setForm,
    savingSettings,
    savingSkills,
    savingSubagents,
    savingKb,
    handleSaveSkills,
    handleSaveSubagents,
    handleSaveSettings,
    handleSaveKb,
    onToggleTool,
    onBulkSelect,
    onTogglePromptId: (id: string) => {
      setForm((prev) => ({
        ...prev,
        selectedPromptIds: toggleSetItem(prev.selectedPromptIds, id),
      }));
    },
    onSelectPromptIds: (ids: Set<string>) => {
      setForm((prev) => ({
        ...prev,
        selectedPromptIds: ids,
      }));
    },
  };
}
