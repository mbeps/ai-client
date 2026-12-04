"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { updateProject } from "@/actions/projects/update-project";
import { useAppStore } from "@/lib/store/use-app-store";
import { toggleSetItem } from "@/lib/toggle-set-item";
import { updateBulkToolSelection } from "@/lib/update-bulk-tool-selection";
import type { SkillMode } from "@/schemas/skill/skill-config";
import type { Project } from "@/types/project/project";

/**
 * Form state managed by {@link useProjectEditor}.
 */
export type ProjectFormState = {
  name: string;
  description: string;
  globalPrompt: string;
  selectedTools: Set<string>;
  skillMode: SkillMode;
  selectedSkillIds: Set<string>;
  promptMode: "all" | "none" | "specific";
  selectedPromptIds: Set<string>;
  selectedSubagentIds: string[];
  selectedKbId: string | null;
};

function resolveStringField(val?: string | null): string {
  return val ? val : "";
}

function resolveSetField(arr?: string[] | null): Set<string> {
  return new Set(arr ? arr : []);
}

/**
 * Builds initial {@link ProjectFormState} from an optional {@link Project}.
 */
export function buildInitialProjectForm(project?: Project): ProjectFormState {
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
      setFormState(updater);
    }, []);

  const handleSaveSkills = async () => {
    setSavingSkills(true);
    try {
      const res = await updateProject(projectId, {
        skillMode: formState.skillMode,
        skillIds: Array.from(formState.selectedSkillIds),
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save project skills");
        return;
      }
      isDirtyRef.current = false;
      toast.success("Project skills saved");
      await loadProjects();
      router.refresh();
    } catch {
      toast.error("Failed to save project skills");
    } finally {
      setSavingSkills(false);
    }
  };

  const handleSaveSubagents = async () => {
    setSavingSubagents(true);
    try {
      const res = await updateProject(projectId, {
        subagentIds: formState.selectedSubagentIds,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save project subagents");
        return;
      }
      isDirtyRef.current = false;
      toast.success("Project subagents saved");
      await loadProjects();
      router.refresh();
    } catch {
      toast.error("Failed to save project subagents");
    } finally {
      setSavingSubagents(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await updateProject(projectId, {
        name: formState.name,
        description: formState.description,
        globalPrompt: formState.globalPrompt,
        tools: Array.from(formState.selectedTools),
        promptMode: formState.promptMode,
        promptIds: Array.from(formState.selectedPromptIds),
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save project settings");
        return;
      }
      isDirtyRef.current = false;
      toast.success("Project settings saved");
      await loadProjects();
      router.refresh();
    } catch {
      toast.error("Failed to save project settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveKb = async () => {
    setSavingKb(true);
    try {
      const res = await updateProject(projectId, {
        name: formState.name,
        description: formState.description,
        globalPrompt: formState.globalPrompt,
        knowledgebaseId: formState.selectedKbId,
        tools: Array.from(formState.selectedTools),
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to associate knowledge base");
        return;
      }
      isDirtyRef.current = false;
      toast.success("Knowledge base associated");
      await loadProjects();
      router.refresh();
    } catch {
      toast.error("Failed to associate knowledge base");
    } finally {
      setSavingKb(false);
    }
  };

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
