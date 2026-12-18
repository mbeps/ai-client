import { render, screen } from "@testing-library/react";
import { headers } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityTab } from "@/app/profile/_components/security/security-tab";

const { ListPasskeys, ListAccounts, Flags } = vi.hoisted(() => ({
  ListPasskeys: vi.fn(),
  ListAccounts: vi.fn(),
  Flags: { NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true },
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/config/env", () => ({ env: Flags }));
vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { listPasskeys: ListPasskeys, listUserAccounts: ListAccounts } },
}));
vi.mock("@/app/profile/_components/security/change-password-form", () => ({
  ChangePasswordForm: () => <div>Change password form</div>,
}));
vi.mock("@/app/profile/_components/security/set-password-button", () => ({
  SetPasswordButton: ({ email }: { email: string }) => (
    <div>Send a setup link to {email}</div>
  ),
}));
vi.mock("@/app/profile/_components/security/two-factor-auth", () => ({
  TwoFactorAuth: ({ isEnabled }: { isEnabled: boolean }) => (
    <div>{isEnabled ? "Disable 2FA" : "Enable 2FA"}</div>
  ),
}));
vi.mock("@/app/profile/_components/security/passkey-management", () => ({
  PasskeyManagement: ({ passkeys }: { passkeys: { name: string }[] }) => (
    <div>{passkeys.map(({ name }) => name).join(", ")}</div>
  ),
}));

describe("Security tab", () => {
  const Email = "taylor@example.com";
  const RequestHeaders = new Headers();

  beforeEach(() => {
    vi.resetAllMocks();
    ListPasskeys.mockResolvedValue([{ name: "Laptop key" }]);
    ListAccounts.mockResolvedValue([{ providerId: "credential" }]);
    vi.mocked(headers).mockResolvedValue(RequestHeaders);
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = true;
  });

  it.each([true, false])(
    "shows password and 2FA management for a credential account (enabled: %s)",
    async (Enabled) => {
      render(await SecurityTab({ email: Email, isTwoFactorEnabled: Enabled }));
      expect(ListPasskeys).toHaveBeenCalledWith({ headers: RequestHeaders });
      expect(ListAccounts).toHaveBeenCalledWith({ headers: RequestHeaders });
      expect(screen.getByText("Change password form")).toBeVisible();
      expect(screen.getByText(Enabled ? "Enabled" : "Disabled")).toBeVisible();
      expect(
        screen.getByText(Enabled ? "Disable 2FA" : "Enable 2FA"),
      ).toBeVisible();
      expect(screen.getByText("Laptop key")).toBeVisible();
    },
  );

  it("offers password setup, but not 2FA controls, to social-only users", async () => {
    ListAccounts.mockResolvedValue([{ providerId: "github" }]);
    render(await SecurityTab({ email: Email, isTwoFactorEnabled: false }));
    expect(screen.getByText(`Send a setup link to ${Email}`)).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Two-Factor Authentication" }),
    ).not.toBeInTheDocument();
  });

  it("keeps passkeys available when password authentication is disabled", async () => {
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = false;
    render(await SecurityTab({ email: Email, isTwoFactorEnabled: true }));
    expect(
      screen.queryByRole("heading", { name: /password|two-factor/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Passkeys" })).toBeVisible();
    expect(screen.getByText("Laptop key")).toBeVisible();
  });
});
