import { render, screen } from "@testing-library/react";
import { headers } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LinkedAccountsPage from "@/app/profile/accounts/page";
import DangerZonePage from "@/app/profile/danger/page";
import GeneralProfilePage from "@/app/profile/general/page";
import SecurityPage from "@/app/profile/security/page";
import SessionsPage from "@/app/profile/sessions/page";
import { ROUTES } from "@/config/routes";

const { GetSession, Flags } = vi.hoisted(() => ({
  GetSession: vi.fn(),
  Flags: { NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true },
}));

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((Location: string) => {
    throw new Error(Location);
  }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { getSession: GetSession } },
}));
vi.mock("@/config/env", () => ({ env: Flags }));
vi.mock("@/app/profile/_components/account/linked-accounts-tab", () => ({
  LinkedAccountsTab: () => <div>Account connections</div>,
}));
vi.mock("@/app/profile/_components/account/account-deletion", () => ({
  AccountDeletion: () => <button type="button">Delete my account</button>,
}));
vi.mock("@/app/profile/_components/profile/profile-update-form", () => ({
  ProfileUpdateForm: ({ user }: { user: { name: string } }) => (
    <div>{user.name}</div>
  ),
}));
vi.mock("@/app/profile/_components/security/security-tab", () => ({
  SecurityTab: ({
    email,
    isTwoFactorEnabled,
  }: {
    email: string;
    isTwoFactorEnabled: boolean;
  }) => (
    <div>
      {email}: {isTwoFactorEnabled ? "Enabled" : "Disabled"}
    </div>
  ),
}));
vi.mock("@/app/profile/_components/session/sessions-tab", () => ({
  SessionsTab: ({
    currentSessionToken,
    userId,
  }: {
    currentSessionToken: string;
    userId: string;
  }) => (
    <div>
      {userId}: {currentSessionToken}
    </div>
  ),
}));

describe("Profile pages", () => {
  const RequestHeaders = new Headers();
  const Session = {
    user: { id: "user-1", name: "Taylor", email: "taylor@example.com" },
    session: { token: "current-token" },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(headers).mockResolvedValue(RequestHeaders);
    GetSession.mockResolvedValue(Session);
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = true;
  });

  it.each([
    ["Linked Accounts", LinkedAccountsPage, "Account connections"],
    ["Danger Zone", DangerZonePage, "Delete my account"],
    ["General Settings", GeneralProfilePage, "Taylor"],
    ["Security", SecurityPage, "taylor@example.com: Disabled"],
    ["Active Sessions", SessionsPage, "user-1: current-token"],
  ] as const)(
    "loads the signed-in user's %s tab",
    async (Heading, Page, Content) => {
      render(await Page());
      expect(GetSession).toHaveBeenCalledWith({ headers: RequestHeaders });
      expect(screen.getByRole("heading", { name: Heading })).toBeVisible();
      expect(screen.getByText(Content)).toBeVisible();
    },
  );

  it.each([
    ["accounts", LinkedAccountsPage],
    ["danger", DangerZonePage],
    ["general", GeneralProfilePage],
    ["security", SecurityPage],
    ["sessions", SessionsPage],
  ] as const)("redirects signed-out users from the %s tab", async (_, Page) => {
    GetSession.mockResolvedValue(null);
    await expect(Page()).rejects.toThrow(ROUTES.AUTH.LOGIN.path);
  });

  it("uses the passwordless security description and preserves the stored 2FA setting", async () => {
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = false;
    GetSession.mockResolvedValue({
      ...Session,
      user: { ...Session.user, twoFactorEnabled: true },
    });
    render(await SecurityPage());
    expect(
      screen.getByText(
        "Manage your account security and authentication methods.",
      ),
    ).toBeVisible();
    expect(screen.getByText("taylor@example.com: Enabled")).toBeVisible();
  });
});
