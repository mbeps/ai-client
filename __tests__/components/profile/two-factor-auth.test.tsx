import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TwoFactorAuth } from "@/app/profile/_components/security/two-factor-auth";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
  unstable_rethrow: vi.fn(),
}));

const mockEnable = vi.fn();
const mockDisable = vi.fn();
const mockVerifyTotp = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    twoFactor: {
      enable: (payload: unknown) => mockEnable(payload),
      disable: (payload: unknown, handlers: unknown) => mockDisable(payload, handlers),
      verifyTotp: (payload: unknown, handlers: any) =>
        mockVerifyTotp(payload, handlers),
    },
  },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const TOTP_DATA = {
  method: "totp",
  totpURI: "otpauth://totp/AI%20Chat%20Client:test@example.com?secret=ABC",
  backupCodes: ["code-one", "code-two"],
};

describe("TwoFactorAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reveals the TOTP QR panel after enabling 2FA", async () => {
    mockEnable.mockResolvedValue({ data: TOTP_DATA });

    render(<TwoFactorAuth isEnabled={false} />);

    await userEvent.type(screen.getByLabelText(/password/i), "CorrectHorse1");
    await userEvent.click(screen.getByRole("button", { name: /enable 2fa/i }));

    // The QR panel replaces the password form; before the fix it never appeared.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /submit code/i }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("ABC")).toBeInTheDocument();
  });

  it("reveals backup codes once the first TOTP code is verified", async () => {
    mockEnable.mockResolvedValue({ data: TOTP_DATA });
    mockVerifyTotp.mockImplementation((_payload: unknown, handlers: any) =>
      handlers.onSuccess({ data: { verified: true } }),
    );

    render(<TwoFactorAuth isEnabled={false} />);

    await userEvent.type(screen.getByLabelText(/password/i), "CorrectHorse1");
    await userEvent.click(screen.getByRole("button", { name: /enable 2fa/i }));

    await userEvent.type(await screen.findByLabelText(/code/i), "123456");
    await userEvent.click(
      screen.getByRole("button", { name: /submit code/i }),
    );

    await waitFor(() => expect(screen.getByText("code-one")).toBeVisible());
    expect(screen.getByText("code-two")).toBeVisible();
    expect(mockRefresh).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("code-one")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enable 2FA" })).toBeVisible();
  });

  it.each([
    ["Invalid password", "Invalid password"],
    ["", "Failed to enable 2FA"],
  ])("keeps the password form and reports failed enrollment (%s)", async (Message, Expected) => {
    mockEnable.mockResolvedValue({ error: { message: Message } });

    render(<TwoFactorAuth isEnabled={false} />);

    await userEvent.type(screen.getByLabelText(/password/i), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: /enable 2fa/i }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /enable 2fa/i }),
      ).toBeInTheDocument(),
    );
    expect(toast.error).toHaveBeenCalledWith(Expected);
    expect(
      screen.queryByRole("button", { name: /submit code/i }),
    ).not.toBeInTheDocument();
  });

  it("rejects unsupported enrollment methods without showing a QR code", async () => {
    mockEnable.mockResolvedValue({ data: { method: "otp" } });
    render(<TwoFactorAuth isEnabled={false} />);
    await userEvent.type(screen.getByLabelText("Password"), "CorrectHorse1");
    await userEvent.click(screen.getByRole("button", { name: "Enable 2FA" }));

    expect(toast.error).toHaveBeenCalledWith("Only authenticator app codes are supported");
    expect(screen.queryByRole("button", { name: "Submit Code" })).not.toBeInTheDocument();
  });

  it("clears the password and refreshes after disabling 2FA", async () => {
    mockDisable.mockImplementationOnce(async (_, Callbacks) => Callbacks.onSuccess());
    render(<TwoFactorAuth isEnabled />);
    await userEvent.type(screen.getByLabelText("Password"), "CorrectHorse1");
    await userEvent.click(screen.getByRole("button", { name: "Disable 2FA" }));

    expect(mockDisable).toHaveBeenCalledWith({ password: "CorrectHorse1" }, expect.any(Object));
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(mockRefresh).toHaveBeenCalledOnce();
  });

  it.each([["Bad password", "Bad password"], ["", "Failed to disable 2FA"]])(
    "reports a failed disable request (%s) without refreshing",
    async (Message, Expected) => {
      mockDisable.mockImplementationOnce(async (_, Callbacks) => Callbacks.onError({ error: { message: Message } }));
      render(<TwoFactorAuth isEnabled />);
      await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
      await userEvent.click(screen.getByRole("button", { name: "Disable 2FA" }));

      expect(toast.error).toHaveBeenCalledWith(Expected);
      expect(mockRefresh).not.toHaveBeenCalled();
    },
  );

  it.each([["Expired code", "Expired code"], ["", "Failed to verify code"]])(
    "lets users retry a failed verification (%s) without showing backup codes",
    async (Message, Expected) => {
      mockEnable.mockResolvedValue({ data: TOTP_DATA });
      mockVerifyTotp.mockImplementationOnce(async (_, Callbacks) => Callbacks.onError({ error: { message: Message } }));
      render(<TwoFactorAuth isEnabled={false} />);
      await userEvent.type(screen.getByLabelText("Password"), "CorrectHorse1");
      await userEvent.click(screen.getByRole("button", { name: "Enable 2FA" }));
      await userEvent.type(await screen.findByLabelText(/code/i), "123456");
      await userEvent.click(screen.getByRole("button", { name: "Submit Code" }));

      expect(toast.error).toHaveBeenCalledWith(Expected);
      expect(screen.queryByText("code-one")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Submit Code" })).toBeEnabled();
      expect(mockRefresh).not.toHaveBeenCalled();
    },
  );
});
