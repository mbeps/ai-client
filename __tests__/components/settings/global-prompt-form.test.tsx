const mockUpdateUserSettings = vi.hoisted(() => vi.fn());
const mockUpdateUserSettingsState = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

let mockUserSettings: { globalSystemPrompt?: string | null } | null = null;

vi.mock("@/actions/user-settings/update-user-settings", () => ({
  updateUserSettings: mockUpdateUserSettings,
}));

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
  }) => (
    <textarea
      aria-label="Global System Prompt"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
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
import { GlobalPromptForm } from "@/components/settings/global-prompt-form";

describe("GlobalPromptForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserSettings = null;
  });

  it("prefers store userSettings.globalSystemPrompt over initialSettings", () => {
    mockUserSettings = { globalSystemPrompt: "From store" };
    render(
      <GlobalPromptForm
        initialSettings={{ globalSystemPrompt: "From initial" }}
      />,
    );

    expect(screen.getByLabelText("Global System Prompt")).toHaveValue(
      "From store",
    );
  });

  it("falls back to initialSettings and empty string when store is null", () => {
    render(
      <GlobalPromptForm
        initialSettings={{ globalSystemPrompt: "From initial" }}
      />,
    );
    expect(screen.getByLabelText("Global System Prompt")).toHaveValue(
      "From initial",
    );

    render(<GlobalPromptForm initialSettings={{ globalSystemPrompt: null }} />);
    const textareas = screen.getAllByLabelText("Global System Prompt");
    expect(textareas[1]).toHaveValue("");
  });

  it("submits updated prompt, updates store, and shows success toast", async () => {
    const updatedRow = {
      id: "s-1",
      userId: "u-1",
      globalSystemPrompt: "Be concise",
    };
    mockUpdateUserSettings.mockResolvedValueOnce({
      ok: true,
      value: updatedRow,
    });

    render(<GlobalPromptForm initialSettings={{ globalSystemPrompt: "" }} />);

    fireEvent.change(screen.getByLabelText("Global System Prompt"), {
      target: { value: "Be concise" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockUpdateUserSettings).toHaveBeenCalledWith({
        globalSystemPrompt: "Be concise",
      });
    });
    expect(mockUpdateUserSettingsState).toHaveBeenCalledWith(updatedRow);
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Settings updated successfully",
    );
  });

  it("shows error toast when updateUserSettings returns failure", async () => {
    mockUpdateUserSettings
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "Custom error" },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "" },
      });

    render(<GlobalPromptForm initialSettings={{ globalSystemPrompt: "" }} />);

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Custom error");
    });

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to update settings");
    });
  });

  it("catches thrown network error and shows error toast", async () => {
    mockUpdateUserSettings.mockRejectedValueOnce(new Error("Network failure"));

    render(<GlobalPromptForm initialSettings={{ globalSystemPrompt: "" }} />);

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to update settings");
    });
  });
});
