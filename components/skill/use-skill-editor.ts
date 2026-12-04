"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { deleteSkill } from "@/actions/skills/delete-skill";
import { exportSkillZip } from "@/actions/skills/export-skill";
import { updateSkill } from "@/actions/skills/update-skill";
import { ROUTES } from "@/config/routes";
import { addOrUpdateFile } from "@/lib/skills/add-or-update-file";
import { deleteFile } from "@/lib/skills/delete-file";
import { deleteFolderPath } from "@/lib/skills/delete-folder-path";
import { moveFile } from "@/lib/skills/move-file";
import { renameFilePath } from "@/lib/skills/rename-file-path";
import { renameFolderPath } from "@/lib/skills/rename-folder-path";
import { cleanPath } from "@/lib/skills/skill-tree-utils";
import { useAppStore } from "@/lib/store/use-app-store";
import { SKILL_DESCRIPTION_MAX_LENGTH } from "@/schemas/skill/skill";
import type { Skill, SkillBundledFile } from "@/types/skill/skill";

/**
 * Validates skill draft fields before saving.
 */
function validateSkillDraft(
  name: string,
  content: string,
  description: string,
): string | null {
  const cleanSlug = name.trim().toLowerCase();
  if (!cleanSlug) {
    return "Skill slug is required";
  }
  if (!/^[a-z0-9-]+$/.test(cleanSlug)) {
    return "Skill slug can only contain lowercase letters, numbers, and hyphens";
  }
  if (!content.trim()) {
    return "Skill instructions content is required";
  }
  if (description.trim().length > SKILL_DESCRIPTION_MAX_LENGTH) {
    return `Skill description must be at most ${SKILL_DESCRIPTION_MAX_LENGTH} characters`;
  }
  return null;
}

function downloadBase64Zip(filename: string, base64: string): void {
  const byteCharacters = atob(base64);
  const byteArray = new Uint8Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteArray[i] = byteCharacters.charCodeAt(i);
  }
  const blob = new Blob([byteArray], { type: "application/zip" });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

function useSkillDirectoryState(
  initialFiles: SkillBundledFile[],
  content: string,
  setContent: (val: string) => void,
  onMarkDirty: () => void,
) {
  const [files, setFiles] = useState<SkillBundledFile[]>(initialFiles);
  const [emptyFolders, setEmptyFolders] = useState<string[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string>("SKILL.md");
  const [fileToMove, setFileToMove] = useState<string | null>(null);
  const [fileToRename, setFileToRename] = useState<string | null>(null);

  const isSkillMd = selectedFilePath === "SKILL.md";
  const activeSubfile = files.find(
    (f) => cleanPath(f.path) === cleanPath(selectedFilePath),
  );
  const activeContent = isSkillMd ? content : (activeSubfile?.content ?? "");

  const handleContentChange = (val: string) => {
    onMarkDirty();
    if (isSkillMd) {
      setContent(val);
    } else {
      setFiles((prev) =>
        prev.map((f) =>
          cleanPath(f.path) === cleanPath(selectedFilePath)
            ? { ...f, content: val }
            : f,
        ),
      );
    }
  };

  const handleCreateFile = (path: string, initialContent = "") => {
    onMarkDirty();
    setFiles((prev) =>
      addOrUpdateFile(prev, { path, content: initialContent }),
    );
    setSelectedFilePath(path);
  };

  const handleCreateFolder = (folderPath: string) => {
    onMarkDirty();
    setEmptyFolders((prev) =>
      Array.from(new Set([...prev, cleanPath(folderPath)])),
    );
  };

  const handleRenameFile = (oldPath: string, newPath: string) => {
    onMarkDirty();
    setFiles((prev) => renameFilePath(prev, oldPath, newPath));
    if (cleanPath(selectedFilePath) === cleanPath(oldPath)) {
      setSelectedFilePath(newPath);
    }
  };

  const handleDeleteFile = (path: string) => {
    onMarkDirty();
    setFiles((prev) => deleteFile(prev, path));
    if (cleanPath(selectedFilePath) === cleanPath(path)) {
      setSelectedFilePath("SKILL.md");
    }
    toast.success(`File "${path}" deleted`);
  };

  const handleRenameFolder = (oldPrefix: string, newPrefix: string) => {
    onMarkDirty();
    setFiles((prev) => renameFolderPath(prev, oldPrefix, newPrefix));
    setEmptyFolders((prev) =>
      prev.map((f) => (f === oldPrefix ? newPrefix : f)),
    );
    const oldWithSlash = `${cleanPath(oldPrefix)}/`;
    if (cleanPath(selectedFilePath).startsWith(oldWithSlash)) {
      const rest = cleanPath(selectedFilePath).slice(oldWithSlash.length);
      setSelectedFilePath(`${cleanPath(newPrefix)}/${rest}`);
    }
  };

  const handleDeleteFolder = (folderPath: string) => {
    onMarkDirty();
    setFiles((prev) => deleteFolderPath(prev, folderPath));
    setEmptyFolders((prev) => prev.filter((f) => f !== cleanPath(folderPath)));
    const folderWithSlash = `${cleanPath(folderPath)}/`;
    if (cleanPath(selectedFilePath).startsWith(folderWithSlash)) {
      setSelectedFilePath("SKILL.md");
    }
  };

  const handleMoveFile = (
    sourcePath: string,
    targetFolder: string,
  ): boolean => {
    try {
      const res = moveFile(files, sourcePath, targetFolder);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to move file");
        return false;
      }
      const { files: updated, newPath } = res.value;
      onMarkDirty();
      setFiles(updated);
      if (cleanPath(selectedFilePath) === cleanPath(sourcePath)) {
        setSelectedFilePath(newPath);
      }
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to move file");
      return false;
    }
  };

  return {
    files,
    setFiles,
    emptyFolders,
    selectedFilePath,
    setSelectedFilePath,
    fileToMove,
    setFileToMove,
    fileToRename,
    setFileToRename,
    isSkillMd,
    activeContent,
    handleContentChange,
    handleCreateFile,
    handleCreateFolder,
    handleRenameFile,
    handleDeleteFile,
    handleRenameFolder,
    handleDeleteFolder,
    handleMoveFile,
  };
}

/**
 * Form state managed by {@link useSkillEditor}.
 */
export type SkillFormState = {
  displayName: string;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
  projectIds: string[];
  assistantIds: string[];
};

function buildInitialSkillForm(skill?: Skill): SkillFormState {
  if (!skill) {
    return {
      displayName: "",
      name: "",
      description: "",
      content: "",
      enabled: true,
      projectIds: [],
      assistantIds: [],
    };
  }

  return {
    displayName: skill.displayName || "",
    name: skill.name,
    description: skill.description || "",
    content: skill.content,
    enabled: skill.enabled,
    projectIds: skill.projectIds ?? [],
    assistantIds: skill.assistantIds ?? [],
  };
}

function buildSkillUpdatePayload(
  form: SkillFormState,
  filesToSave: SkillBundledFile[],
) {
  const cleanDisplay = form.displayName.trim();
  const cleanDesc = form.description.trim();
  return {
    name: form.name.trim().toLowerCase(),
    displayName: cleanDisplay ? cleanDisplay : undefined,
    description: cleanDesc ? cleanDesc : undefined,
    content: form.content,
    enabled: form.enabled,
    projectIds: form.projectIds,
    assistantIds: form.assistantIds,
    files: filesToSave,
  };
}

/**
 * Manages form, bundled directory tree, save, export, and delete state for an Agent Skill.
 * Preserves unsaved edits across background store refreshes.
 */
export function useSkillEditor(skillId: string, initialSkill?: Skill) {
  const router = useRouter();
  const loadSkills = useAppStore((state) => state.loadSkills);

  const [formState, setFormState] = useState<SkillFormState>(() =>
    buildInitialSkillForm(initialSkill),
  );
  const isDirtyRef = useRef(false);
  const lastSyncedSkillIdRef = useRef<string | undefined>(initialSkill?.id);

  const markDirty = useCallback(() => {
    isDirtyRef.current = true;
  }, []);

  const setForm: React.Dispatch<React.SetStateAction<SkillFormState>> =
    useCallback((updater) => {
      isDirtyRef.current = true;
      setFormState(updater);
    }, []);

  const setContent = useCallback(
    (val: string) => {
      setForm((prev) => ({ ...prev, content: val }));
    },
    [setForm],
  );

  const directory = useSkillDirectoryState(
    initialSkill?.files || [],
    formState.content,
    setContent,
    markDirty,
  );

  const [savingSettings, setSavingSettings] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const { setFiles } = directory;

  useEffect(() => {
    if (!initialSkill) return;
    if (lastSyncedSkillIdRef.current !== initialSkill.id) {
      lastSyncedSkillIdRef.current = initialSkill.id;
      isDirtyRef.current = false;
      setFormState(buildInitialSkillForm(initialSkill));
      setFiles(initialSkill.files || []);
      return;
    }
    if (!isDirtyRef.current) {
      setFormState(buildInitialSkillForm(initialSkill));
      setFiles(initialSkill.files || []);
    }
  }, [initialSkill, setFiles]);

  const handleSave = async (updatedFiles?: SkillBundledFile[]) => {
    const validationError = validateSkillDraft(
      formState.name,
      formState.content,
      formState.description,
    );
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSavingSettings(true);
    try {
      const filesToSave = updatedFiles ? updatedFiles : directory.files;
      const payload = buildSkillUpdatePayload(formState, filesToSave);
      const res = await updateSkill(skillId, payload);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save skill");
        return;
      }

      isDirtyRef.current = false;
      if (updatedFiles) directory.setFiles(updatedFiles);
      await loadSkills();
      toast.success("Skill saved");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save skill",
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await deleteSkill(skillId);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete skill");
        setDeleting(false);
        return;
      }
      toast.success("Skill deleted");
      await loadSkills();
      router.refresh();
      router.push(ROUTES.SETTINGS.SKILLS.path);
    } catch {
      toast.error("Failed to delete skill");
      setDeleting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await exportSkillZip(skillId);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to export skill bundle");
        return;
      }
      const { filename, base64 } = res.value;
      downloadBase64Zip(filename, base64);
      toast.success("Skill package downloaded");
    } catch {
      toast.error("Failed to export skill bundle");
    } finally {
      setExporting(false);
    }
  };

  return {
    form: formState,
    setForm,
    directory,
    savingSettings,
    deleting,
    exporting,
    handleSave,
    handleDelete,
    handleExport,
  };
}
