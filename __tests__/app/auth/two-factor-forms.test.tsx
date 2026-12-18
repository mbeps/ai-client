import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackupCodeTab } from "@/app/auth/2fa/_components/backup-code-tab";
import { TotpForm } from "@/app/auth/2fa/_components/totp-form";
import { ROUTES } from "@/config/routes";

const { Push, ShowError, VerifyTotp, VerifyBackupCode } = vi.hoisted(() => ({
  Push: vi.fn(),
  ShowError: vi.fn(),
  VerifyTotp: vi.fn(),
  VerifyBackupCode: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: Push }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: ShowError } }));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    twoFactor: { verifyTotp: VerifyTotp, verifyBackupCode: VerifyBackupCode },
  },
}));

describe.each([
  ["authenticator", TotpForm, "Code", "123456", VerifyTotp],
  ["backup code", BackupCodeTab, "Backup Code", "backup-123", VerifyBackupCode],
] as const)("%s verification", (_, Form, Label, Code, Verify) => {
  beforeEach(() => {
    vi.resetAllMocks();
    Verify.mockResolvedValue(undefined);
  });

  it("rejects empty input before asking Better Auth to verify it", async () => {
    render(<Form />);
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await screen.findByText(/code (must be|is required)/i);
    expect(Verify).not.toHaveBeenCalled();
  });

  it("submits the code and navigates home only after verification succeeds", async () => {
    Verify.mockImplementationOnce(async (_, Callbacks) => {
      expect(Push).not.toHaveBeenCalled();
      Callbacks.onSuccess();
    });
    render(<Form />);
    fireEvent.change(screen.getByLabelText(Label), { target: { value: Code } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));

    await waitFor(() => expect(Push).toHaveBeenCalledWith(ROUTES.HOME.path));
    expect(Verify).toHaveBeenCalledWith({ code: Code }, expect.any(Object));
    expect(ShowError).not.toHaveBeenCalled();
  });

  it.each([
    ["Code expired", "Code expired"],
    ["", "Failed to verify code"],
  ])(
    "keeps the challenge open and reports a failed verification (%s)",
    async (Message, Expected) => {
      Verify.mockImplementationOnce(async (_, Callbacks) => {
        Callbacks.onError({ error: { message: Message } });
      });
      render(<Form />);
      fireEvent.change(screen.getByLabelText(Label), {
        target: { value: Code },
      });
      fireEvent.click(screen.getByRole("button", { name: "Verify" }));

      await waitFor(() => expect(ShowError).toHaveBeenCalledWith(Expected));
      expect(Push).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Verify" })).toBeEnabled();
    },
  );
});
