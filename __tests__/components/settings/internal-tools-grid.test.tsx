const mockUpdateInternalToolApproval = vi.hoisted(() => vi.fn());
const mockUseResourceHydration = vi.hoisted(() => vi.fn());
const mockUpdateUserSettingsState = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

let mockUserSettings: { internalToolApprovals: string | null } | null = null;

vi.mock("@/actions/user-settings/update-internal-tool-approval", () => ({
  updateInternalToolApproval: mockUpdateInternalToolApproval,
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: mockUseResourceHydration,
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    selector: (s: {
      userSettings: typeof mockUserSettings;
      updateUserSettingsState: typeof mockUpdateUserSettingsState;
    }) => unknown,
  ) =>
    selector({
      userSettings: mockUserSettings,
      updateUserSettingsState: mockUpdateUserSettingsState,
    }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InternalToolsGrid } from "@/components/settings/internal-tools-grid";
import { groupToolsByCategory } from "@/config/tools";

describe("InternalToolsGrid", () => {
  const groups = groupToolsByCategory();

  beforeEach(() => {
    vi.clearAllMocks();
    mockUserSettings = null;
    mockUseResourceHydration.mockReturnValue({
      isLoading: false,
      loadingResources: [],
    });
  });

  it("hydrates userSettings via useResourceHydration on mount", () => {
    render(<InternalToolsGrid groups={groups} />);
    expect(mockUseResourceHydration).toHaveBeenCalledWith(["userSettings"]);
  });

  it("applies overrides from userSettings and updates approval on toggle", async () => {
    mockUserSettings = {
      internalToolApprovals: JSON.stringify({ manage_skill: "auto" }),
    };
    mockUpdateInternalToolApproval.mockResolvedValue({
      ok: true,
      value: { internalToolApprovals: null },
    });

    render(<InternalToolsGrid groups={groups} />);

    // manage_skill is overridden to auto, so clicking Require approval toggles it back to ask
    const autoRadio = screen.getByRole("radio", {
      name: "Auto-approve Manage Skill",
    });
    const askRadio = screen.getByRole("radio", {
      name: "Require approval for Manage Skill",
    });
    expect(autoRadio).toHaveAttribute("aria-checked", "true");

    fireEvent.click(askRadio);

    await waitFor(() => {
      expect(mockUpdateInternalToolApproval).toHaveBeenCalledWith({
        toolName: "manage_skill",
        approval: "ask",
      });
    });
    expect(mockUpdateUserSettingsState).toHaveBeenCalledWith({
      internalToolApprovals: null,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Tool set to require approval",
    );
  });

  it("shows success toast for auto-approve, block, and error toast on failure", async () => {
    mockUserSettings = { internalToolApprovals: null };
    mockUpdateInternalToolApproval.mockResolvedValueOnce({
      ok: true,
      value: { internalToolApprovals: JSON.stringify({ manage_skill: "auto" }) },
    });

    render(<InternalToolsGrid groups={groups} />);

    const autoRadio = screen.getByRole("radio", {
      name: "Auto-approve Manage Skill",
    });
    fireEvent.click(autoRadio);

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Tool set to auto-approve");
    });

    mockUpdateInternalToolApproval.mockResolvedValueOnce({
      ok: true,
      value: {
        internalToolApprovals: JSON.stringify({ manage_skill: "block" }),
      },
    });

    const blockRadio = screen.getByRole("radio", {
      name: "Block Manage Skill",
    });
    fireEvent.click(blockRadio);

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Tool blocked");
    });

    mockUpdateInternalToolApproval.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "Failed to save" },
    });

    fireEvent.click(autoRadio);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to save");
    });

    mockUpdateInternalToolApproval.mockRejectedValueOnce(
      new Error("Network error"),
    );

    fireEvent.click(autoRadio);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Failed to update tool approval",
      );
    });
    expect(autoRadio).not.toBeDisabled();
  });
});
