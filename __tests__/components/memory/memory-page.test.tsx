import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs } from "@/__tests__/test-utils/nuqs-wrapper";
import { TooltipProvider } from "@/components/ui/tooltip";

const render = (ui: React.ReactElement) =>
  renderWithNuqs(<TooltipProvider>{ui}</TooltipProvider>);

let hasSettings = true;
let hasMemories = true;

const {
  mockLoadMemories,
  mockLoadProjects,
  mockLoadUserSettings,
  mockUpdateUserSettingsState,
  mockToggleMemoryEnabled,
  mockDeleteMemories,
  mockRemoveMemories,
  mockMemories,
  mockProjects,
  mockUserSettings,
} = vi.hoisted(() => ({
  mockLoadMemories: vi.fn(),
  mockLoadProjects: vi.fn(),
  mockLoadUserSettings: vi.fn(),
  mockUpdateUserSettingsState: vi.fn(),
  mockToggleMemoryEnabled: vi.fn(),
  mockDeleteMemories: vi.fn(),
  mockRemoveMemories: vi.fn(),
  mockUserSettings: { memoryEnabled: true } as { memoryEnabled: boolean },
  mockProjects: [
    {
      id: "proj-alpha",
      name: "Alpha",
    },
  ],
  mockMemories: [
    {
      id: "mem-1",
      userId: "user-1",
      projectId: null as string | null,
      content: "Uses Arch Linux",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    },
    {
      id: "mem-2",
      userId: "user-1",
      projectId: null as string | null,
      content: "Prefers concise code",
      createdAt: new Date("2026-01-02"),
      updatedAt: new Date("2026-01-02"),
    },
    {
      id: "mem-proj-1",
      userId: "user-1",
      projectId: "proj-alpha" as string | null,
      content: "Alpha deploys to Fly.io",
      createdAt: new Date("2026-01-03"),
      updatedAt: new Date("2026-01-03"),
    },
  ],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/actions/user-settings/toggle-memory-enabled", () => ({
  toggleMemoryEnabled: (enabled: boolean) => mockToggleMemoryEnabled(enabled),
}));

vi.mock("@/actions/memories/delete-memories", () => ({
  deleteMemories: (input: any) => mockDeleteMemories(input),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: any) =>
    selector({
      memories: hasMemories ? mockMemories : [],
      projects: mockProjects,
      loadMemories: mockLoadMemories,
      loadProjects: mockLoadProjects,
      removeMemories: mockRemoveMemories,
      userSettings: hasSettings ? mockUserSettings : null,
      loadUserSettings: mockLoadUserSettings,
      updateUserSettingsState: mockUpdateUserSettingsState,
      loadError: null,
    }),
}));

import MemoryPage from "@/app/settings/memory/page";

describe("MemoryPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hasSettings = true;
    hasMemories = true;
    mockUserSettings.memoryEnabled = true;
    mockToggleMemoryEnabled.mockResolvedValue({
      ok: true,
      value: { memoryEnabled: false },
    });
    mockDeleteMemories.mockResolvedValue({ ok: true, value: undefined });
  });

  it("calls loadMemories and loadUserSettings on mount and renders list of memories", () => {
    render(<MemoryPage />);

    expect(mockLoadMemories).toHaveBeenCalled();
    expect(mockLoadProjects).toHaveBeenCalled();
    expect(mockLoadUserSettings).toHaveBeenCalled();
    expect(screen.getByText("Uses Arch Linux")).toBeInTheDocument();
    expect(screen.getByText("Prefers concise code")).toBeInTheDocument();
    expect(
      screen.queryByText("Alpha deploys to Fly.io"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: /toggle memory/i }),
    ).toBeInTheDocument();
  });

  it("shows project memories with project name badge when toggled to All", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    expect(
      screen.queryByText("Alpha deploys to Fly.io"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^all$/i }));

    expect(screen.getByText("Alpha deploys to Fly.io")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^global$/i }));
    expect(
      screen.queryByText("Alpha deploys to Fly.io"),
    ).not.toBeInTheDocument();
  });

  it("filters memories by content query", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    const searchInput = screen.getByPlaceholderText(/search memories/i);
    await user.type(searchInput, "Arch");

    expect(screen.getByText("Uses Arch Linux")).toBeInTheDocument();
    expect(screen.queryByText("Prefers concise code")).not.toBeInTheDocument();
  });

  it("toggles memory enabled status when switch is clicked", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    const switchBtn = screen.getByRole("switch", { name: /toggle memory/i });
    expect(switchBtn).toBeChecked();

    await user.click(switchBtn);

    expect(mockUpdateUserSettingsState).toHaveBeenCalledWith({
      memoryEnabled: false,
    });
    expect(mockToggleMemoryEnabled).toHaveBeenCalledWith(false);
  });

  it("handles multi-selection and bulk deletion", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    // Click select all
    const selectAllBtn = screen.getByRole("button", { name: /select all/i });
    await user.click(selectAllBtn);

    // Verify selected count tag inside button and delete button
    expect(screen.getByText("2")).toBeInTheDocument();
    const deleteSelectedBtn = screen.getByRole("button", {
      name: /delete selected/i,
    });
    await user.click(deleteSelectedBtn);

    // Dialog should show confirmation
    expect(
      screen.getByText(/Are you sure you want to delete 2 memories\?/i),
    ).toBeInTheDocument();

    // Confirm deletion
    const confirmBtn = screen.getByRole("button", { name: /^delete$/i });
    await user.click(confirmBtn);

    expect(mockDeleteMemories).toHaveBeenCalledWith({
      ids: ["mem-1", "mem-2"],
    });
    expect(mockRemoveMemories).toHaveBeenCalledWith(["mem-1", "mem-2"]);
  });

  it("handles single item deletion via unified deleteMemories", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    // Click single item delete (first card is mem-2 because sortByUpdatedAt orders mem-2 2026-01-02 ahead of mem-1 2026-01-01)
    const deleteBtns = screen.getAllByRole("button", { name: /delete/i });
    await user.click(deleteBtns[0]);

    // Confirm dialog
    expect(
      screen.getByText(/Are you sure you want to delete this memory\?/i),
    ).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: /^delete$/i });
    await user.click(confirmBtn);

    expect(mockDeleteMemories).toHaveBeenCalledWith({
      ids: ["mem-2"],
    });
    expect(mockRemoveMemories).toHaveBeenCalledWith(["mem-2"]);
  });

  it("opens an empty add dialog or an editor populated with the selected memory", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);
    await user.click(screen.getByRole("button", { name: "Add Memory" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox")).toHaveValue("");
    await user.keyboard("{Escape}");
    await user.click(screen.getAllByRole("button", { name: "Edit memory" })[0]);
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox")).toHaveValue("Prefers concise code");
  });

  it("can clear a single selection or the entire selection without deleting", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);
    const selection = screen.getAllByRole("checkbox", { name: "Select memory" })[0];
    await user.click(selection);
    expect(selection).toBeChecked();
    await user.click(selection);
    expect(selection).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: /^Select All/ }));
    await user.click(screen.getByRole("button", { name: /Deselect All/ }));
    expect(screen.queryByRole("button", { name: "Delete Selected" })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Delete memory" })[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mockDeleteMemories).not.toHaveBeenCalled();
  });

  it("shows no selection toolbar for an empty list and prevents adding when disabled", async () => {
    hasMemories = false;
    mockUserSettings.memoryEnabled = false;
    mockToggleMemoryEnabled.mockResolvedValueOnce({ ok: true, value: { memoryEnabled: true } });
    const user = userEvent.setup();
    render(<MemoryPage />);
    expect(screen.queryByRole("button", { name: "Select All" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Memory" })).toBeDisabled();
    await user.click(screen.getByRole("switch", { name: "Toggle memory" }));
    expect(mockToggleMemoryEnabled).toHaveBeenCalledWith(true);
  });

  it.each([
    [true, { ok: false, error: { message: "Not allowed" } }, false, "Not allowed"],
    [false, { ok: false, error: { message: "" } }, false, "Failed to update memory setting"],
    [true, new Error("Connection interrupted"), true, "Connection interrupted"],
    [false, "connection interrupted", true, "Failed to update memory setting"],
  ])("restores loaded settings on toggle failure (settings loaded=%s)", async (loaded, response, rejected, expected) => {
    hasSettings = loaded;
    if (rejected) mockToggleMemoryEnabled.mockRejectedValueOnce(response);
    else mockToggleMemoryEnabled.mockResolvedValueOnce(response);
    const user = userEvent.setup();
    render(<MemoryPage />);
    await user.click(screen.getByRole("switch", { name: "Toggle memory" }));
    if (loaded) expect(mockUpdateUserSettingsState.mock.calls).toEqual([
      [{ memoryEnabled: false }], [{ memoryEnabled: true }],
    ]);
    else expect(mockUpdateUserSettingsState).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expected);
  });

  it.each([
    [{ ok: false, error: { message: "Deletion refused" } }, false, "Deletion refused"],
    [{ ok: false, error: { message: "" } }, false, "Failed to delete memories"],
    [new Error("Connection interrupted"), true, "Connection interrupted"],
    ["connection interrupted", true, "Failed to delete memories"],
  ])("keeps the memory when deletion fails (%j)", async (response, rejected, expected) => {
    if (rejected) mockDeleteMemories.mockRejectedValueOnce(response);
    else mockDeleteMemories.mockResolvedValueOnce(response);
    const user = userEvent.setup();
    render(<MemoryPage />);
    await user.click(screen.getAllByRole("button", { name: "Delete memory" })[0]);
    await user.click(screen.getByRole("button", { name: /^Delete$/ }));
    expect(mockRemoveMemories).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expected);
  });

  it("clears selection when switching scope filter so hidden project memories cannot be bulk deleted", async () => {
    const user = userEvent.setup();
    render(<MemoryPage />);

    await user.click(screen.getByRole("button", { name: /^all$/i }));
    await user.click(screen.getByRole("button", { name: /select all/i }));
    expect(screen.getByText("3")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^global$/i }));

    expect(
      screen.queryByRole("button", { name: /delete selected/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /select all/i }),
    ).toBeInTheDocument();
  });
});
