import { redirect } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import ProfilePage from "@/app/profile/page";
import SettingsPage from "@/app/settings/page";
import { ROUTES } from "@/config/routes";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  unstable_rethrow: vi.fn(),
}));

describe("Settings index redirects", () => {
  it.each([
    ["profile", ProfilePage, ROUTES.PROFILE.GENERAL.path],
    ["settings", SettingsPage, ROUTES.SETTINGS.DASHBOARD.path],
  ] as const)(
    "redirects the %s index to its default tab",
    (_, Page, Destination) => {
      Page();
      expect(redirect).toHaveBeenLastCalledWith(Destination);
    },
  );
});
