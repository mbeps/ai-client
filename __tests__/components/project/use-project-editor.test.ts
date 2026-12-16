import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/types/project/project";

const { mockUpdateProject, mockRefresh, mockToastError, mockToastSuccess } =
  vi.hoisted(() => ({
    mockUpdateProject: vi.fn(),
    mockRefresh: vi.fn(),
    mockToastError: vi.fn(),
    mockToastSuccess: vi.fn(),
  }));

vi.mock("@/actions/projects/update-project", () => ({
  updateProject: (...args: unknown[]) => mockUpdateProject(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

import { useProjectEditor } from "@/components/project/use-project-editor";
import { useAppStore } from "@/lib/store/use-app-store";

const BASE_PROJECT: Project = {
  id: "proj-1",
  userId: "user-1",
  name: "Project One",
  description: "Desc",
  globalPrompt: "Global",
  tools: ["tool-1"],
  skillMode: "dynamic",
  skillIds: ["sk-1"],
  promptMode: "all",
  promptIds: ["p-1"],
  subagentIds: ["sub-1"],
  knowledgebaseId: "kb-1",
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

describe("useProjectEditor", () => {
  const mockLoadProjects = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ loadProjects: mockLoadProjects });
  });

  it("preserves mid-save edits when loadProjects refreshes the store", async () => {
    let resolveUpdate!: (val: { ok: true; value: Project }) => void;
    mockUpdateProject.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ project }) => useProjectEditor("proj-1", project),
      { initialProps: { project: BASE_PROJECT } },
    );

    act(() => {
      result.current.setForm((prev) => ({
        ...prev,
        name: "  Trimmed Name  ",
        description: "  Trimmed Desc  ",
      }));
    });

    let savePromise!: Promise<void>;
    act(() => {
      savePromise = result.current.handleSaveSettings();
    });

    // Edit while save is in flight
    act(() => {
      result.current.setForm((prev) => ({
        ...prev,
        name: "Typed While Saving",
      }));
    });

    await act(async () => {
      resolveUpdate({ ok: true, value: BASE_PROJECT });
      await savePromise;
    });

    expect(mockUpdateProject).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({
        name: "Trimmed Name",
        description: "Trimmed Desc",
      }),
    );

    rerender({ project: { ...BASE_PROJECT, name: "Trimmed Name" } });
    expect(result.current.form.name).toBe("Typed While Saving");
  });

  it("handleSaveKb sends ONLY knowledgebaseId", async () => {
    mockUpdateProject.mockResolvedValueOnce({ ok: true, value: BASE_PROJECT });

    const { result } = renderHook(() =>
      useProjectEditor("proj-1", BASE_PROJECT),
    );

    act(() => {
      result.current.setForm((prev) => ({
        ...prev,
        name: "Unsaved Name",
        selectedKbId: "kb-2",
      }));
    });

    await act(async () => {
      await result.current.handleSaveKb();
    });

    expect(mockUpdateProject).toHaveBeenCalledWith("proj-1", {
      knowledgebaseId: "kb-2",
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("Knowledge base associated");
  });

  it("handles error results and thrown errors across save handlers", async () => {
    mockUpdateProject.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    });

    const { result } = renderHook(() =>
      useProjectEditor("proj-1", BASE_PROJECT),
    );

    await act(async () => {
      await result.current.handleSaveSkills();
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to save project skills");

    mockUpdateProject.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleSaveSubagents();
    });
    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to save project subagents",
    );

    mockUpdateProject.mockResolvedValueOnce({ ok: true, value: BASE_PROJECT });
    await act(async () => {
      await result.current.handleSaveSubagents();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("Project subagents saved");
  });

  it("resyncs on project ID change and updates tools/prompts helpers", async () => {
    const { result, rerender } = renderHook(
      ({ project }) => useProjectEditor(project.id, project),
      { initialProps: { project: BASE_PROJECT } },
    );

    act(() => {
      result.current.onToggleTool("internal", "search");
      result.current.onBulkSelect("internal", ["a", "b"], true);
      result.current.onTogglePromptId("p-2");
      result.current.onSelectPromptIds(new Set(["p-3"]));
    });

    expect(result.current.form.selectedTools.has("internal:tool:a")).toBe(true);
    expect(result.current.form.selectedPromptIds).toEqual(new Set(["p-3"]));

    rerender({ project: { ...BASE_PROJECT, id: "proj-2", name: "Proj 2" } });
    await waitFor(() => {
      expect(result.current.form.name).toBe("Proj 2");
    });
  });
});
