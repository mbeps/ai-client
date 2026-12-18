import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordForm } from "@/app/auth/reset-password/_components/reset-password-form";

const mocks = vi.hoisted(() => ({
  query: new URLSearchParams(),
  push: vi.fn(),
  resetPassword: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => mocks.query,
}));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { resetPassword: mocks.resetPassword } }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

describe("password reset form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.query = new URLSearchParams("token=reset-token");
    mocks.resetPassword.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it.each(["", "token=reset-token&error=expired"])("rejects invalid reset links (%s)", (query) => {
    mocks.query = new URLSearchParams(query);
    render(<ResetPasswordForm />);
    expect(screen.getByText("Invalid Reset Link")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to login/i })).toHaveAttribute("href", "/auth/login");
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("validates the password before submission", async () => {
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: /reset password/i }));
    expect(await screen.findByText("Password must be at least 6 characters")).toBeInTheDocument();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("disables submission while the reset request is pending", async () => {
    let finish!: () => void;
    mocks.resetPassword.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText("Password"), "secure-password");
    const button = screen.getByRole("button", { name: /reset password/i });
    await userEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    finish();
    await waitFor(() => expect(screen.getByRole("button", { name: /reset password/i })).toBeEnabled());
  });

  it("submits the token and redirects after success", async () => {
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText("Password"), "secure-password");
    await userEvent.click(screen.getByRole("button", { name: /reset password/i }));
    await waitFor(() => expect(mocks.resetPassword).toHaveBeenCalledOnce());
    const [payload, callbacks] = mocks.resetPassword.mock.calls[0];
    expect(payload).toEqual({ newPassword: "secure-password", token: "reset-token" });
    vi.useFakeTimers();
    callbacks.onSuccess();
    expect(mocks.success).toHaveBeenCalledWith("Password reset successful", expect.any(Object));
    expect(mocks.push).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.push).toHaveBeenCalledWith("/auth/login");
  });

  it("displays server errors and a fallback message", async () => {
    render(<ResetPasswordForm />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secure-password" } });
    fireEvent.submit(screen.getByRole("button", { name: /reset password/i }).closest("form")!);
    await waitFor(() => expect(mocks.resetPassword).toHaveBeenCalledOnce());
    const callbacks = mocks.resetPassword.mock.calls[0][1];
    callbacks.onError({ error: { message: "Expired token" } });
    callbacks.onError({ error: { message: "" } });
    expect(mocks.error).toHaveBeenNthCalledWith(1, "Expired token");
    expect(mocks.error).toHaveBeenNthCalledWith(2, "Failed to reset password");
  });
});
