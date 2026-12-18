import { fireEvent, render, screen } from "@testing-library/react";
import { headers } from "next/headers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TwoFactorPage from "@/app/auth/2fa/page";
import ResetPasswordPage from "@/app/auth/reset-password/page";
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
vi.mock("@/config/env", () => ({ env: Flags }));
vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { getSession: GetSession } },
}));
vi.mock("@/app/auth/2fa/_components/totp-form", () => ({
  TotpForm: () => <div>Enter authenticator code</div>,
}));
vi.mock("@/app/auth/2fa/_components/backup-code-tab", () => ({
  BackupCodeTab: () => <div>Enter a backup code</div>,
}));
vi.mock("@/app/auth/reset-password/_components/reset-password-form", () => ({
  ResetPasswordForm: () => <div>Choose a new password</div>,
}));

describe("Auth challenge pages", () => {
  const RequestHeaders = new Headers();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(headers).mockResolvedValue(RequestHeaders);
    GetSession.mockResolvedValue(null);
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = true;
  });

  it("offers an authenticator and a backup code during the 2FA challenge", async () => {
    render(await TwoFactorPage());
    expect(GetSession).toHaveBeenCalledWith({ headers: RequestHeaders });
    expect(screen.getByText("Enter authenticator code")).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Backup Code" }), {
      button: 0,
    });
    expect(screen.getByText("Enter a backup code")).toBeVisible();
  });

  it("redirects an already signed-in user away from the challenge", async () => {
    GetSession.mockResolvedValue({ user: { id: "user-1" } });
    await expect(TwoFactorPage()).rejects.toThrow(ROUTES.HOME.path);
  });

  it("shows the reset form when password authentication is enabled", () => {
    render(<ResetPasswordPage />);
    expect(screen.getByText("Choose a new password")).toBeVisible();
  });

  it("redirects to login when password authentication is disabled", () => {
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = false;
    expect(ResetPasswordPage).toThrow(ROUTES.AUTH.LOGIN.path);
  });
});
