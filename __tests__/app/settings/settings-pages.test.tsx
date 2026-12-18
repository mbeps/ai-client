import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserSettings } from "@/actions/user-settings/get-user-settings";
import AppSettingsPage from "@/app/settings/app/page";
import ProviderSettingsPage from "@/app/settings/providers/page";
import { requireSession } from "@/lib/auth/require-session";

vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: vi.fn(),
}));
vi.mock("@/lib/auth/require-session", () => ({ requireSession: vi.fn() }));
vi.mock("@/components/settings/general-settings-tabs", () => ({
  GeneralSettingsTabs: ({
    initialSettings,
  }: {
    initialSettings: { globalSystemPrompt?: string };
  }) => (
    <div>{initialSettings.globalSystemPrompt ?? "No saved preferences"}</div>
  ),
}));
vi.mock("@/components/settings/providers/provider-settings-client", () => ({
  ProviderSettingsClient: ({
    initialSettings,
  }: {
    initialSettings: { globalSystemPrompt?: string } | null;
  }) => (
    <div>
      {initialSettings?.globalSystemPrompt ?? "No provider preferences"}
    </div>
  ),
}));

describe.each([
  ["General Settings", AppSettingsPage, "No saved preferences"],
  ["Providers", ProviderSettingsPage, "No provider preferences"],
] as const)("%s page", (Title, Page, EmptyState) => {
  beforeEach(() => vi.clearAllMocks());

  it("loads saved settings and supplies them to the client view", async () => {
    vi.mocked(getUserSettings).mockResolvedValueOnce({
      ok: true,
      value: {
        id: "settings-1",
        userId: "user-1",
        globalSystemPrompt: "Be concise",
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultKbModelId: null,
        memoryEnabled: true,
        defaultAutoApprove: false,
        internalToolApprovals: null,
        createdAt: new Date("2026-11-20T10:00:00Z"),
        updatedAt: new Date("2026-11-20T10:00:00Z"),
      },
    });
    render(await Page());
    expect(screen.getByRole("heading", { name: Title })).toBeVisible();
    expect(screen.getByText("Be concise")).toBeVisible();
  });

  it("uses defaults when settings cannot be loaded", async () => {
    vi.mocked(getUserSettings).mockResolvedValueOnce({
      ok: false,
      error: {
        code: "INTERNAL",
        ref: "test-error",
        message: "Could not load settings",
      },
    });
    render(await Page());
    expect(screen.getByText(EmptyState)).toBeVisible();
  });
});

it("does not load provider settings if the session guard rejects", async () => {
  vi.clearAllMocks();
  const Redirect = new Error("Login required");
  vi.mocked(requireSession).mockRejectedValueOnce(Redirect);
  await expect(ProviderSettingsPage()).rejects.toBe(Redirect);
  expect(getUserSettings).not.toHaveBeenCalled();
});
