import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileUpdateForm } from "@/app/profile/_components/profile/profile-update-form";
import { ChangePasswordForm } from "@/app/profile/_components/security/change-password-form";

const { Refresh, UpdateUser, ChangePassword, SuccessToast, ErrorToast } =
  vi.hoisted(() => ({
    Refresh: vi.fn(),
    UpdateUser: vi.fn(),
    ChangePassword: vi.fn(),
    SuccessToast: vi.fn(),
    ErrorToast: vi.fn(),
  }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: Refresh }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { updateUser: UpdateUser, changePassword: ChangePassword },
}));
vi.mock("sonner", () => ({
  toast: { success: SuccessToast, error: ErrorToast },
}));

beforeEach(() => vi.resetAllMocks());

describe("Profile update", () => {
  const Profile = { name: "Taylor", email: "taylor@example.com" };

  it("updates the name while leaving the email immutable", async () => {
    UpdateUser.mockResolvedValueOnce({ error: null });
    render(<ProfileUpdateForm user={Profile} />);
    expect(screen.getByDisplayValue(Profile.email)).toBeDisabled();
    expect(screen.getByLabelText("Name")).toHaveValue(Profile.name);
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Tay" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Update Profile" }),
    );

    expect(UpdateUser).toHaveBeenCalledWith({ name: "Tay" });
    expect(SuccessToast).toHaveBeenCalledWith("Profile updated successfully");
    expect(Refresh).toHaveBeenCalledOnce();
  });

  it.each([
    ["Name unavailable", "Name unavailable"],
    ["", "Failed to update profile"],
  ])(
    "preserves the edited name when saving fails (%s)",
    async (Message, Expected) => {
      UpdateUser.mockResolvedValueOnce({ error: { message: Message } });
      render(<ProfileUpdateForm user={Profile} />);
      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Tay" },
      });
      await userEvent.click(
        screen.getByRole("button", { name: "Update Profile" }),
      );

      expect(ErrorToast).toHaveBeenCalledWith(Expected);
      expect(screen.getByLabelText("Name")).toHaveValue("Tay");
      expect(Refresh).not.toHaveBeenCalled();
    },
  );
});

describe("Password change", () => {
  const Current = "old-password";
  const Next = "new-password";

  function EnterPasswords() {
    fireEvent.change(screen.getByLabelText("Current Password"), {
      target: { value: Current },
    });
    fireEvent.change(screen.getByLabelText("New Password"), {
      target: { value: Next },
    });
  }

  it("sends the user's session-revocation choice and clears the form after success", async () => {
    ChangePassword.mockImplementationOnce(async (_, Callbacks) =>
      Callbacks.onSuccess(),
    );
    render(<ChangePasswordForm />);
    EnterPasswords();
    const RevokeCheckbox = screen.getByRole("checkbox", {
      name: "Log out other sessions",
    });
    expect(RevokeCheckbox).toBeChecked();
    await userEvent.click(RevokeCheckbox);
    await userEvent.click(
      screen.getByRole("button", { name: "Change Password" }),
    );

    expect(ChangePassword).toHaveBeenCalledWith(
      {
        currentPassword: Current,
        newPassword: Next,
        revokeOtherSessions: false,
      },
      expect.any(Object),
    );
    expect(SuccessToast).toHaveBeenCalledWith("Password changed successfully");
    expect(screen.getByLabelText("Current Password")).toHaveValue("");
    expect(screen.getByLabelText("New Password")).toHaveValue("");
    expect(RevokeCheckbox).toBeChecked();
  });

  it.each([
    ["Incorrect password", "Incorrect password"],
    ["", "Failed to change password"],
  ])("reports a rejected password change (%s)", async (Message, Expected) => {
    ChangePassword.mockImplementationOnce(async (_, Callbacks) =>
      Callbacks.onError({ error: { message: Message } }),
    );
    render(<ChangePasswordForm />);
    EnterPasswords();
    await userEvent.click(
      screen.getByRole("button", { name: "Change Password" }),
    );

    expect(ErrorToast).toHaveBeenCalledWith(Expected);
    expect(SuccessToast).not.toHaveBeenCalled();
    expect(screen.getByLabelText("New Password")).toHaveValue(Next);
  });
});
