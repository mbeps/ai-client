import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PasskeyButton } from "@/app/auth/login/_components/buttons/passkey-button";
import { SocialAuthButtons } from "@/app/auth/login/_components/buttons/social-auth-buttons";
import { EmailVerification } from "@/app/auth/login/_components/forms/email-verification";
import { ForgotPassword } from "@/app/auth/login/_components/forms/forgot-password";
import { AccountDeletion } from "@/app/profile/_components/account/account-deletion";
import { SetPasswordButton } from "@/app/profile/_components/security/set-password-button";
import { ROUTES } from "@/config/routes";

const Mocks = vi.hoisted(() => ({
  Push: vi.fn(),
  Refetch: vi.fn(),
  Passkey: vi.fn(),
  Social: vi.fn(),
  ResetPassword: vi.fn(),
  SendVerification: vi.fn(),
  DeleteUser: vi.fn(),
  SuccessToast: vi.fn(),
  ErrorToast: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: Mocks.Push }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: Mocks.SuccessToast, error: Mocks.ErrorToast },
}));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({ refetch: Mocks.Refetch }),
    signIn: { passkey: Mocks.Passkey, social: Mocks.Social },
    requestPasswordReset: Mocks.ResetPassword,
    sendVerificationEmail: Mocks.SendVerification,
    deleteUser: Mocks.DeleteUser,
  },
}));

const Email = "taylor@example.com";

beforeEach(() => {
  vi.resetAllMocks();
  Mocks.Passkey.mockResolvedValue({ error: null });
  Mocks.Social.mockResolvedValue({ error: null });
  Mocks.ResetPassword.mockResolvedValue({ error: null });
  Mocks.SendVerification.mockResolvedValue({ error: null });
  Mocks.DeleteUser.mockResolvedValue({ error: null });
});
afterEach(() => vi.useRealTimers());

describe("Sign-in actions", () => {
  it("starts passkey authentication on click and refreshes the session on success", async () => {
    Mocks.Passkey.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onSuccess();
      return { error: null };
    });
    render(<PasskeyButton />);
    expect(Mocks.Passkey).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Use Passkey" }));
    expect(Mocks.Passkey).toHaveBeenCalledWith(
      { autoFill: false },
      expect.any(Object),
    );
    expect(Mocks.Refetch).toHaveBeenCalledOnce();
    expect(Mocks.Push).toHaveBeenCalledWith(ROUTES.HOME.path);
  });

  it.each([
    ["Google", "google"],
    ["GitHub", "github"],
    ["Discord", "discord"],
  ])(
    "starts %s sign-in with home as the callback destination",
    async (Name, Provider) => {
      render(<SocialAuthButtons />);
      await userEvent.click(screen.getByRole("button", { name: Name }));
      expect(Mocks.Social).toHaveBeenCalledWith({
        provider: Provider,
        callbackURL: ROUTES.HOME.path,
      });
    },
  );
});

describe("Password and account actions", () => {
  it("returns to sign-in without sending a reset email", async () => {
    const OpenSignInTab = vi.fn();
    render(<ForgotPassword openSignInTab={OpenSignInTab} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(OpenSignInTab).toHaveBeenCalledOnce();
    expect(Mocks.ResetPassword).not.toHaveBeenCalled();
  });

  it("sends a password reset link and reports success", async () => {
    Mocks.ResetPassword.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onSuccess();
    });
    render(<ForgotPassword openSignInTab={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: Email },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Send Reset Email" }),
    );
    expect(Mocks.ResetPassword).toHaveBeenCalledWith(
      { email: Email, redirectTo: ROUTES.AUTH.RESET_PASSWORD.path },
      expect.any(Object),
    );
    expect(Mocks.SuccessToast).toHaveBeenCalledWith(
      "Password reset email sent",
    );
  });

  it.each([
    ["Mail unavailable", "Mail unavailable"],
    ["", "Failed to send password reset email"],
  ])("reports password email failures (%s)", async (Message, Expected) => {
    Mocks.ResetPassword.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onError({ error: { message: Message } });
    });
    render(<ForgotPassword openSignInTab={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: Email },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Send Reset Email" }),
    );
    expect(Mocks.ErrorToast).toHaveBeenCalledWith(Expected);
  });

  it("lets a passwordless account request a password setup email", async () => {
    render(<SetPasswordButton email={Email} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Send Password Reset Email" }),
    );
    expect(Mocks.ResetPassword).toHaveBeenCalledWith({
      email: Email,
      redirectTo: ROUTES.AUTH.RESET_PASSWORD.path,
    });
    expect(Mocks.SuccessToast).toHaveBeenCalledWith(
      "Password reset email sent",
    );
  });

  it("requires confirmation before initiating account deletion", async () => {
    const User = userEvent.setup();
    render(<AccountDeletion />);
    const Delete = screen.getByRole("button", {
      name: "Delete Account Permanently",
    });
    await User.click(Delete);
    await User.click(screen.getByRole("button", { name: "Cancel" }));
    expect(Mocks.DeleteUser).not.toHaveBeenCalled();
    await User.click(Delete);
    await User.click(screen.getByRole("button", { name: "Yes" }));

    await waitFor(() =>
      expect(Mocks.DeleteUser).toHaveBeenCalledWith({
        callbackURL: ROUTES.HOME.path,
      }),
    );
    expect(Mocks.SuccessToast).toHaveBeenCalledWith(
      "Account deletion initiated. Please check your email to confirm.",
    );
  });
});

it("resends a verification email only after the cooldown and starts a new countdown", async () => {
  vi.useFakeTimers();
  render(<EmailVerification email={Email} />);
  expect(
    screen.getByRole("button", { name: "Resend Email (30)" }),
  ).toBeDisabled();
  expect(Mocks.SendVerification).not.toHaveBeenCalled();

  await act(async () => vi.advanceTimersByTimeAsync(29_000));
  expect(
    screen.getByRole("button", { name: "Resend Email (1)" }),
  ).toBeDisabled();
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  const Resend = screen.getByRole("button", { name: "Resend Email" });
  expect(Resend).toBeEnabled();

  await act(async () => {
    fireEvent.click(Resend);
  });
  expect(Mocks.SendVerification).toHaveBeenCalledWith({
    email: Email,
    callbackURL: ROUTES.HOME.path,
  });
  expect(
    screen.getByRole("button", { name: "Resend Email (30)" }),
  ).toBeDisabled();
  expect(Mocks.SuccessToast).toHaveBeenCalledWith("Verification email sent!");
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
});
