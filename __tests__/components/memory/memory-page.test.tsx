import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs } from "@/__tests__/test-utils/nuqs-wrapper";
import { TooltipProvider } from "@/components/ui/tooltip";

const render = (ui: React.ReactElement) =>
  renderWithNuqs(<TooltipProvider>{ui}</TooltipProvider>);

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

vi.mock("@/actions/user-settings/toggle-memory-enabled", () => ({
  toggleMemoryEnabled: (enabled: boolean) => mockToggleMemoryEnabled(enabled),
}));

vi.mock("@/actions/memories/delete-memories", () => ({
  deleteMemories: (input: any) => mockDeleteMemories(input),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: any) =>
    selector({
      memories: mockMemories,
      projects: mockProjects,
      loadMemories: mockLoadMemories,
      loadProjects: mockLoadProjects,
      removeMemories: mockRemoveMemories,
      userSettings: mockUserSettings,
      loadUserSettings: mockLoadUserSettings,
      updateUserSettingsState: mockUpdateUserSettingsState,
      loadError: null,
    }),
}));

import MemoryPage from "@/app/settings/memory/page";

describe("MemoryPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
