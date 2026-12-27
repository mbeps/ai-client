import { act, renderHook as rtlRenderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNuqsWrapper } from "@/__tests__/test-utils/nuqs-wrapper";
import type { Skill } from "@/types/skill/skill";

const renderHook: typeof rtlRenderHook = (callback, options) =>
  rtlRenderHook(callback, {
    ...options,
    wrapper: options?.wrapper ?? createNuqsWrapper(),
  });

const {
  mockPush,
  mockRefresh,
  mockToastSuccess,
  mockToastInfo,
  mockToastError,
  mockLoadSkills,
  mockUpdateSkill,
  mockDeleteSkill,
  mockExportSkillZip,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastInfo: vi.fn(),
  mockToastError: vi.fn(),
  mockLoadSkills: vi.fn().mockResolvedValue(undefined),
  mockUpdateSkill: vi.fn(),
  mockDeleteSkill: vi.fn(),
  mockExportSkillZip: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    info: mockToastInfo,
    error: mockToastError,
  },
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: any) => any) =>
    selector({ loadSkills: mockLoadSkills }),
}));

vi.mock("@/actions/skills/update-skill", () => ({
  updateSkill: mockUpdateSkill,
}));

vi.mock("@/actions/skills/delete-skill", () => ({
  deleteSkill: mockDeleteSkill,
}));

vi.mock("@/actions/skills/export-skill", () => ({
  exportSkillZip: mockExportSkillZip,
}));

import { useSkillEditor } from "@/components/skill/use-skill-editor";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    userId: "user-1",
    name: "my-skill",
    displayName: "My Skill",
    description: "A skill",
    content: "# Instructions",
    files: [{ path: "references/guide.md", content: "Guide" }],
    enabled: true,
    projectIds: ["proj-1"],
    agentIds: ["agent-1"],
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

describe("useSkillEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves agentIds and handles undefined or partial initialSkill", () => {
    const { result: emptyResult, rerender: emptyRerender } = renderHook(
      ({ skill }) => useSkillEditor("skill-0", skill),
      { initialProps: { skill: undefined as Skill | undefined } },
    );
    expect(emptyResult.current.form.name).toBe("");
    expect(emptyResult.current.form.agentIds).toEqual([]);
    emptyRerender({ skill: undefined });

    const skillWithNulls = makeSkill({
      displayName: "",
      description: "",
      files: undefined as unknown as any,
      projectIds: undefined as unknown as string[],
      agentIds: undefined,
    });
    const { result: nullResult } = renderHook(() =>
      useSkillEditor("skill-1", skillWithNulls),
    );
    expect(nullResult.current.form.displayName).toBe("");
    expect(nullResult.current.form.projectIds).toEqual([]);
    expect(nullResult.current.form.agentIds).toEqual([]);

    const skillWithAgentIds = makeSkill({
      agentIds: ["agent-99"],
    });
    const { result } = renderHook(() =>
      useSkillEditor("skill-1", skillWithAgentIds),
    );
    expect(result.current.form.agentIds).toEqual(["agent-99"]);
  });

  it("resets directory and modal state when switching to a different initialSkill.id", () => {
    const skill1 = makeSkill({ id: "skill-1", name: "one" });
    const skill2 = makeSkill({
      id: "skill-2",
      name: "two",
      files: undefined as unknown as any,
    });

    const { result, rerender } = renderHook(
      ({ id, skill }) => useSkillEditor(id, skill),
      { initialProps: { id: "skill-1", skill: skill1 } },
    );

    act(() => {
      result.current.directory.handleCreateFolder("temp-dir");
      result.current.directory.setSelectedFilePath("references/guide.md");
      result.current.directory.setFileToMove("references/guide.md");
      result.current.directory.setFileToRename("references/guide.md");
    });

    expect(result.current.directory.emptyFolders).toEqual(["temp-dir"]);
    expect(result.current.directory.selectedFilePath).toBe("references/guide.md");

    rerender({ id: "skill-2", skill: skill2 });

    expect(result.current.form.name).toBe("two");
    expect(result.current.directory.files).toEqual([]);
    expect(result.current.directory.emptyFolders).toEqual([]);
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");
    expect(result.current.directory.fileToMove).toBeNull();
    expect(result.current.directory.fileToRename).toBeNull();
  });

  it("preserves mid-save edits when store refreshes after an in-flight save (editVersionRef)", async () => {
    let resolveSave!: (res: any) => void;
    mockUpdateSkill.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );

    const initial = makeSkill({ id: "skill-1", content: "Initial body" });
    const { result, rerender } = renderHook(
      ({ skill }) => useSkillEditor("skill-1", skill),
      { initialProps: { skill: initial } },
    );

    // Start save
    let savePromise!: Promise<void>;
    act(() => {
      savePromise = result.current.handleSave();
    });

    // User edits content while save is in flight
    act(() => {
      result.current.directory.handleContentChange("Mid-save user edit");
    });

    // Save finishes
    await act(async () => {
      resolveSave({ ok: true, value: initial });
      await savePromise;
    });

    // Store refreshes initialSkill with old saved snapshot
    rerender({
      skill: makeSkill({ id: "skill-1", content: "Initial body" }),
    });

    expect(result.current.form.content).toBe("Mid-save user edit");
  });

  it("syncs subsequent store refreshes after a clean save with no mid-save edits", async () => {
    const initial = makeSkill({ id: "skill-1", content: "V1" });
    mockUpdateSkill.mockResolvedValueOnce({ ok: true, value: initial });

    const { result, rerender } = renderHook(
      ({ skill }) => useSkillEditor("skill-1", skill),
      { initialProps: { skill: initial } },
    );

    act(() => {
      result.current.directory.handleContentChange("V2");
    });

    await act(async () => {
      await result.current.handleSave([
        { path: "references/guide.md", content: "Updated" },
      ]);
    });

    // Clean save without updatedFiles and empty description
    act(() => {
      result.current.setForm((p) => ({ ...p, description: "   " }));
    });
    mockUpdateSkill.mockResolvedValueOnce({ ok: true, value: initial });
    await act(async () => {
      await result.current.handleSave();
    });

    rerender({
      skill: makeSkill({ id: "skill-1", content: "V2 from server" }),
    });

    expect(result.current.form.content).toBe("V2 from server");
  });

  it("updates and deletes nested emptyFolders prefixes on folder rename and delete", () => {
    const skill = makeSkill({
      files: [{ path: "docs/sub/a.md", content: "a" }],
    });
    const { result } = renderHook(() => useSkillEditor("skill-1", skill));

    act(() => {
      result.current.directory.handleCreateFolder("docs");
      result.current.directory.handleCreateFolder("docs/nested");
      result.current.directory.handleCreateFolder("docs/nested/deep");
      result.current.directory.handleCreateFolder("other");
      result.current.directory.setSelectedFilePath("docs/sub/a.md");
    });

    act(() => {
      result.current.directory.setSelectedFilePath("SKILL.md");
    });
    act(() => {
      result.current.directory.handleRenameFolder("docs", "guides");
      result.current.directory.handleDeleteFolder("guides");
    });

    expect(result.current.directory.emptyFolders).toEqual(["other"]);
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");

    // Re-create and rename/delete while selected
    act(() => {
      result.current.directory.handleCreateFolder("docs");
      result.current.directory.handleCreateFolder("docs/nested");
      result.current.directory.handleCreateFolder("docs/nested/deep");
      result.current.directory.handleCreateFile("docs/sub/a.md", "a");
    });

    act(() => {
      result.current.directory.handleRenameFolder("docs", "guides");
    });

    expect(result.current.directory.emptyFolders).toEqual([
      "other",
      "guides",
      "guides/nested",
      "guides/nested/deep",
    ]);
    expect(result.current.directory.selectedFilePath).toBe("guides/sub/a.md");

    act(() => {
      result.current.directory.handleDeleteFolder("guides");
    });

    expect(result.current.directory.emptyFolders).toEqual(["other"]);
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");
  });

  it("supports file CRUD, moveFile error/throw handling, validation errors, delete, and export", async () => {
    const skill = makeSkill();
    const { result } = renderHook(() => useSkillEditor("skill-1", skill));

    // Create, edit subfile, rename, move, delete file
    act(() => {
      result.current.directory.handleCreateFile("scripts/run.sh", "#!/bin/sh");
    });
    expect(result.current.directory.selectedFilePath).toBe("scripts/run.sh");

    act(() => {
      result.current.directory.handleContentChange("echo hi");
    });
    expect(result.current.directory.activeContent).toBe("echo hi");

    act(() => {
      result.current.directory.handleRenameFile(
        "scripts/run.sh",
        "scripts/exec.sh",
      );
    });
    expect(result.current.directory.selectedFilePath).toBe("scripts/exec.sh");

    act(() => {
      const okMove = result.current.directory.handleMoveFile(
        "scripts/exec.sh",
        "bin",
      );
      expect(okMove).toBe(true);
    });
    expect(result.current.directory.selectedFilePath).toBe("bin/exec.sh");

    act(() => {
      const badMove = result.current.directory.handleMoveFile(
        "bin/exec.sh",
        "../bad",
      );
      expect(badMove).toBe(false);
    });
    expect(mockToastError).toHaveBeenCalled();

    act(() => {
      result.current.directory.setSelectedFilePath("non-existent.md");
    });
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");
    expect(result.current.directory.activeContent).toBe("# Instructions");

    // Rename and move a non-selected file
    act(() => {
      result.current.directory.setSelectedFilePath("SKILL.md");
      result.current.directory.handleRenameFile(
        "references/guide.md",
        "references/guide-v2.md",
      );
      result.current.directory.handleMoveFile("references/guide-v2.md", "docs");
    });
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");

    act(() => {
      result.current.directory.handleDeleteFile("docs/guide-v2.md");
    });
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");
    expect(mockToastInfo).toHaveBeenCalledWith(
      "Pending deletion — Save Changes to apply",
    );
    expect(result.current.isDirty).toBe(true);

    act(() => {
      result.current.directory.setSelectedFilePath("bin/exec.sh");
    });
    act(() => {
      result.current.directory.handleDeleteFile("bin/exec.sh");
    });
    expect(result.current.directory.selectedFilePath).toBe("SKILL.md");

    // Validation errors
    act(() => {
      result.current.setForm((p) => ({ ...p, name: "" }));
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(mockToastError).toHaveBeenCalledWith("Skill slug is required");

    act(() => {
      result.current.setForm((p) => ({ ...p, name: "Invalid Slug!" }));
    });
    await act(async () => {
      await result.current.handleSave();
    });

    act(() => {
      result.current.setForm((p) => ({
        ...p,
        name: "valid-slug",
        content: "   ",
      }));
    });
    await act(async () => {
      await result.current.handleSave();
    });

    act(() => {
      result.current.setForm((p) => ({
        ...p,
        content: "ok",
        description: "x".repeat(501),
      }));
    });
    await act(async () => {
      await result.current.handleSave();
    });

    // Save error (with and without message) & throw (Error vs non-Error)
    act(() => {
      result.current.setForm((p) => ({
        ...p,
        displayName: "",
        description: "ok",
      }));
    });
    mockUpdateSkill.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to save skill");

    mockUpdateSkill.mockRejectedValueOnce(new Error("Network down"));
    await act(async () => {
      await result.current.handleSave();
    });
    expect(mockToastError).toHaveBeenCalledWith("Network down");

    mockUpdateSkill.mockRejectedValueOnce("non-error");
    await act(async () => {
      await result.current.handleSave();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to save skill");

    // Delete error (empty message), throw, success
    mockDeleteSkill.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await act(async () => {
      await result.current.handleDelete();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to delete skill");

    mockDeleteSkill.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleDelete();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to delete skill");

    mockDeleteSkill.mockResolvedValueOnce({ ok: true, value: undefined });
    await act(async () => {
      await result.current.handleDelete();
    });
    expect(mockPush).toHaveBeenCalledWith("/settings/skills");

    // Export error (empty message), throw, success
    mockExportSkillZip.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await act(async () => {
      await result.current.handleExport();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to export skill bundle");

    mockExportSkillZip.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleExport();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to export skill bundle");

    const createObjectURL = vi.fn(() => "blob:1");
    const revokeObjectURL = vi.fn();
    window.URL.createObjectURL = createObjectURL;
    window.URL.revokeObjectURL = revokeObjectURL;
    mockExportSkillZip.mockResolvedValueOnce({
      ok: true,
      value: { filename: "my-skill.zip", base64: btoa("zip") },
    });
    await act(async () => {
      await result.current.handleExport();
    });
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalled();
  });
});
