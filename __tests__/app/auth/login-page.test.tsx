import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignUpTab } from "@/app/auth/login/_components/tabs/sign-up-tab";
import LoginPage from "@/app/auth/login/page";
import { renderWithNuqs } from "@/__tests__/test-utils/nuqs-wrapper";
import { ROUTES } from "@/config/routes";

const { GetSession, SignIn, SignUp, Router, ShowError, Flags } = vi.hoisted(
  () => ({
    GetSession: vi.fn(),
    SignIn: vi.fn(),
    SignUp: vi.fn(),
    Router: { push: vi.fn() },
    ShowError: vi.fn(),
    Flags: { NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true },
  }),
);
vi.mock("next/navigation", () => ({
  useRouter: () => Router,
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/config/env", () => ({ env: Flags }));
vi.mock("sonner", () => ({ toast: { error: ShowError } }));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    getSession: GetSession,
    signIn: { email: SignIn },
    signUp: { email: SignUp },
  },
}));
vi.mock("@/app/auth/login/_components/buttons/passkey-button", () => ({
  PasskeyButton: () => <button type="button">Use Passkey</button>,
}));
vi.mock("@/app/auth/login/_components/buttons/social-auth-buttons", () => ({
  SocialAuthButtons: () => <button type="button">Google</button>,
}));
vi.mock("@/app/auth/login/_components/forms/email-verification", () => ({
  EmailVerification: ({ email }: { email: string }) => (
    <div>Verification sent to {email}</div>
  ),
}));

const Email = "taylor@example.com";
const Password = "long-test-password";

function EnterCredentials() {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: Email },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: Password },
  });
}

function OpenRegistration() {
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Sign Up" }), {
    button: 0,
  });
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Taylor" },
  });
  EnterCredentials();
}

beforeEach(() => {
  vi.resetAllMocks();
  Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = true;
  GetSession.mockResolvedValue({ data: null });
});

describe("Login page", () => {
  it("redirects a user who already has a session", async () => {
    GetSession.mockResolvedValueOnce({ data: { user: { id: "user-1" } } });
    renderWithNuqs(<LoginPage />);
    await waitFor(() =>
      expect(Router.push).toHaveBeenCalledWith(ROUTES.HOME.path),
    );
  });

  it("shows passkey and social sign-in without password fields when passwords are disabled", () => {
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = false;
    renderWithNuqs(<LoginPage />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use Passkey" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Google" })).toBeVisible();
  });

  it("returns from password recovery to sign-in", async () => {
    renderWithNuqs(<LoginPage />);
    await userEvent.click(
      screen.getByRole("button", { name: "Forgot password?" }),
    );
    expect(
      screen.getByRole("button", { name: "Send Reset Email" }),
    ).toBeVisible();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: "Sign In" })).toBeVisible();
  });

  it("signs in with the submitted credentials and navigates home on success", async () => {
    SignIn.mockImplementationOnce(async (_, Callbacks) =>
      Callbacks.onSuccess(),
    );
    renderWithNuqs(<LoginPage />);
    EnterCredentials();
    await userEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(SignIn).toHaveBeenCalledWith(
      { email: Email, password: Password, callbackURL: ROUTES.HOME.path },
      expect.any(Object),
    );
    expect(Router.push).toHaveBeenCalledWith(ROUTES.HOME.path);
  });

  it("prompts for email verification when Better Auth rejects an unverified account", async () => {
    SignIn.mockImplementationOnce(async (_, Callbacks) =>
      Callbacks.onError({
        error: { code: "EMAIL_NOT_VERIFIED", message: "Verify your address" },
      }),
    );
    renderWithNuqs(<LoginPage />);
    EnterCredentials();
    await userEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(screen.getByText(`Verification sent to ${Email}`)).toBeVisible();
    expect(ShowError).toHaveBeenCalledWith("Verify your address");
    expect(Router.push).not.toHaveBeenCalled();
  });

  it("leaves the sign-in form open when credentials are rejected", async () => {
    SignIn.mockImplementationOnce(async (_, Callbacks) =>
      Callbacks.onError({
        error: { code: "INVALID_EMAIL_OR_PASSWORD", message: "" },
      }),
    );
    renderWithNuqs(<LoginPage />);
    EnterCredentials();
    await userEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(ShowError).toHaveBeenCalledWith("Failed to sign in");
    expect(screen.getByRole("button", { name: "Sign In" })).toBeVisible();
    expect(Router.push).not.toHaveBeenCalled();
  });
});

describe("Registration", () => {
  it.each([true, false])(
    "prompts for verification only when the new address is unverified (%s)",
    async (Verified) => {
      SignUp.mockResolvedValueOnce({
        error: null,
        data: { user: { emailVerified: Verified } },
      });
      renderWithNuqs(<LoginPage />);
      OpenRegistration();
      await userEvent.click(screen.getByRole("button", { name: "Sign Up" }));

      expect(SignUp).toHaveBeenCalledWith(
        {
          name: "Taylor",
          email: Email,
          password: Password,
          callbackURL: ROUTES.HOME.path,
        },
        expect.any(Object),
      );
      const Verification = screen.queryByText(`Verification sent to ${Email}`);
      if (Verified) expect(Verification).not.toBeInTheDocument();
      else expect(Verification).toBeVisible();
    },
  );

  it.each([
    ["Email is already registered", "Email is already registered"],
    ["", "Failed to sign up"],
  ])(
    "reports failed registration without opening verification (%s)",
    async (Message, Expected) => {
      SignUp.mockImplementationOnce(async (_, Callbacks) => {
        const ErrorResult = { message: Message };
        Callbacks.onError({ error: ErrorResult });
        return { error: ErrorResult, data: null };
      });
      renderWithNuqs(<LoginPage />);
      OpenRegistration();
      await userEvent.click(screen.getByRole("button", { name: "Sign Up" }));

      expect(ShowError).toHaveBeenCalledWith(Expected);
      expect(
        screen.queryByText(`Verification sent to ${Email}`),
      ).not.toBeInTheDocument();
    },
  );

  it("renders a disabled notice instead of accepting registrations when password auth is off", () => {
    Flags.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD = false;
    render(<SignUpTab openEmailVerificationTab={vi.fn()} />);
    expect(
      screen.getByText("Email registration is currently disabled."),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Sign Up" }),
    ).not.toBeInTheDocument();
  });
});
