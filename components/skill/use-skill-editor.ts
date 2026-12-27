"use client";

import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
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

/**
 * Decodes a base64-encoded zip payload and triggers a browser file download.
 */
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

/**
 * Manages bundled skill files, empty folders, selection, and file-tree mutations.
 */
function useSkillDirectoryState(
  initialFiles: SkillBundledFile[],
  content: string,
  setContent: (val: string) => void,
  onMarkDirty: () => void,
) {
  const [files, setFiles] = useState<SkillBundledFile[]>(initialFiles);
  const [emptyFolders, setEmptyFolders] = useState<string[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useQueryState(
    "file",
    parseAsString.withDefault("SKILL.md").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [fileToMove, setFileToMove] = useState<string | null>(null);
  const [fileToRename, setFileToRename] = useState<string | null>(null);
  const [fileToDelete, setFileToDelete] = useState<string | null>(null);

  const isRawSkillMd = selectedFilePath === "SKILL.md";
  const matchedSubfile = files.find(
    (f) => cleanPath(f.path) === cleanPath(selectedFilePath),
  );
  // Fall back to SKILL.md when the URL points to a missing/stale file path
  // so edits are never marked dirty and silently dropped.
  const effectiveSelectedFilePath =
    isRawSkillMd || matchedSubfile ? selectedFilePath : "SKILL.md";
  const isSkillMd = effectiveSelectedFilePath === "SKILL.md";
  const activeSubfile = isSkillMd ? undefined : matchedSubfile;
  const activeContent = isSkillMd ? content : (activeSubfile?.content ?? "");

  const handleContentChange = (val: string) => {
    onMarkDirty();
    if (isSkillMd) {
      setContent(val);
    } else {
      setFiles((prev) =>
        prev.map((f) =>
          cleanPath(f.path) === cleanPath(effectiveSelectedFilePath)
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
    toast.info("Pending deletion — Save Changes to apply");
  };

  const handleRenameFolder = (oldPrefix: string, newPrefix: string) => {
    onMarkDirty();
    setFiles((prev) => renameFolderPath(prev, oldPrefix, newPrefix));
    const cleanedOld = cleanPath(oldPrefix);
    const cleanedNew = cleanPath(newPrefix);
    const oldWithSlash = `${cleanedOld}/`;
    setEmptyFolders((prev) =>
      Array.from(
        new Set(
          prev.map((f) => {
            const cleanedF = cleanPath(f);
            if (cleanedF === cleanedOld) return cleanedNew;
            if (cleanedF.startsWith(oldWithSlash)) {
              return `${cleanedNew}/${cleanedF.slice(oldWithSlash.length)}`;
            }
            return cleanedF;
          }),
        ),
      ),
    );
    if (cleanPath(selectedFilePath).startsWith(oldWithSlash)) {
      const rest = cleanPath(selectedFilePath).slice(oldWithSlash.length);
      setSelectedFilePath(`${cleanedNew}/${rest}`);
    }
  };

  const handleDeleteFolder = (folderPath: string) => {
    onMarkDirty();
    setFiles((prev) => deleteFolderPath(prev, folderPath));
    const cleanedFolder = cleanPath(folderPath);
    const folderWithSlash = `${cleanedFolder}/`;
    setEmptyFolders((prev) =>
      prev.filter((f) => {
        const cleanedF = cleanPath(f);
        return (
          cleanedF !== cleanedFolder && !cleanedF.startsWith(folderWithSlash)
        );
      }),
    );
    if (cleanPath(selectedFilePath).startsWith(folderWithSlash)) {
      setSelectedFilePath("SKILL.md");
    }
  };

  const resetDirectory = useCallback(
    (nextFiles: SkillBundledFile[]) => {
      setFiles(nextFiles);
      setEmptyFolders([]);
      setSelectedFilePath("SKILL.md");
      setFileToMove(null);
      setFileToRename(null);
      setFileToDelete(null);
    },
    [setSelectedFilePath],
  );

  const handleMoveFile = (
    sourcePath: string,
    targetFolder: string,
  ): boolean => {
    const res = moveFile(files, sourcePath, targetFolder);
    if (!res.ok) {
      toast.error(res.error.message);
      return false;
    }
    const { files: updated, newPath } = res.value;
    onMarkDirty();
    setFiles(updated);
    if (cleanPath(selectedFilePath) === cleanPath(sourcePath)) {
      setSelectedFilePath(newPath);
    }
    return true;
  };

  return {
    files,
    setFiles,
    emptyFolders,
    selectedFilePath: effectiveSelectedFilePath,
    setSelectedFilePath,
    fileToMove,
    setFileToMove,
    fileToRename,
    setFileToRename,
    fileToDelete,
    setFileToDelete,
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
    resetDirectory,
  };
}

/**
 * Form state managed by {@link useSkillEditor}.
 */
type SkillFormState = {
  displayName: string;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
  projectIds: string[];
  agentIds: string[];
};

/**
 * Builds the initial {@link SkillFormState} from an optional {@link Skill} record.
 */
function buildInitialSkillForm(skill?: Skill): SkillFormState {
  if (!skill) {
    return {
      displayName: "",
      name: "",
      description: "",
      content: "",
      enabled: true,
      projectIds: [],
      agentIds: [],
    };
  }

  return {
    displayName: skill.displayName || "",
    name: skill.name,
    description: skill.description || "",
    content: skill.content,
    enabled: skill.enabled,
    projectIds: skill.projectIds ?? [],
    agentIds: skill.agentIds ?? [],
  };
}

/**
 * Builds the update payload for saving a skill, omitting owner-only fields for non-owners.
 */
function buildSkillUpdatePayload(
  form: SkillFormState,
  filesToSave: SkillBundledFile[],
  isOwner: boolean,
) {
  const cleanDisplay = form.displayName.trim();
  const cleanDesc = form.description.trim();
  if (!isOwner) {
    return {
      displayName: cleanDisplay ? cleanDisplay : undefined,
      description: cleanDesc ? cleanDesc : undefined,
      content: form.content,
      files: filesToSave,
    };
  }
  return {
    name: form.name.trim().toLowerCase(),
    displayName: cleanDisplay ? cleanDisplay : undefined,
    description: cleanDesc ? cleanDesc : undefined,
    content: form.content,
    enabled: form.enabled,
    projectIds: form.projectIds,
    agentIds: form.agentIds,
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
  const [isDirty, setIsDirty] = useState(false);
  const editVersionRef = useRef(0);
  const lastSyncedSkillIdRef = useRef<string | undefined>(initialSkill?.id);
  const lastSyncedSkillRef = useRef<Skill | undefined>(initialSkill);

  const markDirty = useCallback(() => {
    isDirtyRef.current = true;
    setIsDirty(true);
    editVersionRef.current += 1;
  }, []);

  const setForm: React.Dispatch<React.SetStateAction<SkillFormState>> =
    useCallback((updater) => {
      isDirtyRef.current = true;
      setIsDirty(true);
      editVersionRef.current += 1;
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

  const { setFiles, resetDirectory } = directory;

  useEffect(() => {
    if (!initialSkill) return;
    if (lastSyncedSkillIdRef.current !== initialSkill.id) {
      lastSyncedSkillIdRef.current = initialSkill.id;
      lastSyncedSkillRef.current = initialSkill;
      isDirtyRef.current = false;
      setIsDirty(false);
      setFormState(buildInitialSkillForm(initialSkill));
      resetDirectory(initialSkill.files || []);
      return;
    }
    if (lastSyncedSkillRef.current === initialSkill) return;
    lastSyncedSkillRef.current = initialSkill;
    if (!isDirtyRef.current) {
      setFormState(buildInitialSkillForm(initialSkill));
      setFiles(initialSkill.files || []);
    }
  }, [initialSkill, resetDirectory, setFiles]);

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

    const isOwner =
      !initialSkill?.access || initialSkill.access.role === "owner";
    const saveVersion = editVersionRef.current;
    setSavingSettings(true);
    try {
      const filesToSave = updatedFiles ? updatedFiles : directory.files;
      const payload = buildSkillUpdatePayload(formState, filesToSave, isOwner);
      const res = await updateSkill(skillId, payload);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save skill");
        return;
      }

      if (editVersionRef.current === saveVersion) {
        isDirtyRef.current = false;
        setIsDirty(false);
        if (updatedFiles) directory.setFiles(updatedFiles);
      }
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
    isDirty,
    handleSave,
    handleDelete,
    handleExport,
  };
}
