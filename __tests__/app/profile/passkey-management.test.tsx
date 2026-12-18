import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PasskeyManagement } from "@/app/profile/_components/security/passkey-management";

const mocks = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn(), refresh: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { passkey: { addPasskey: mocks.add, deletePasskey: mocks.remove } } }));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("@/components/auth/buttons/better-auth-action-button", () => ({
  BetterAuthActionButton: ({ action }: { action: () => void }) => <button type="button" onClick={action}>Delete passkey</button>,
}));

describe("passkey management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.add.mockResolvedValue({});
    mocks.remove.mockResolvedValue({ error: null });
  });

  it("shows an empty state and validates the new passkey name", async () => {
    const user = userEvent.setup();
    render(<PasskeyManagement passkeys={[]} />);
    expect(screen.getByText("No passkeys yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /new passkey/i }));
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("registers a passkey and closes the dialog after success", async () => {
    const user = userEvent.setup();
    mocks.add.mockImplementationOnce(async (_data, options) => options.onSuccess());
    render(<PasskeyManagement passkeys={[]} />);
    await user.click(screen.getByRole("button", { name: /new passkey/i }));
    await user.type(screen.getByLabelText("Name"), "Laptop");
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalledOnce());
    expect(mocks.add.mock.calls[0][0]).toEqual({ name: "Laptop" });
    expect(mocks.refresh).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("reports registration errors and leaves the dialog open", async () => {
    const user = userEvent.setup();
    mocks.add.mockImplementationOnce(async (_data, options) => {
      options.onError({ error: { message: "Device unavailable" } });
      options.onError({ error: { message: "" } });
    });
    render(<PasskeyManagement passkeys={[]} />);
    await user.click(screen.getByRole("button", { name: /new passkey/i }));
    await user.type(screen.getByLabelText("Name"), "Laptop");
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(2));
    expect(mocks.error).toHaveBeenNthCalledWith(1, "Device unavailable");
    expect(mocks.error).toHaveBeenNthCalledWith(2, "Failed to add passkey");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("clears an abandoned name when the dialog is reopened", async () => {
    const user = userEvent.setup();
    render(<PasskeyManagement passkeys={[]} />);
    await user.click(screen.getByRole("button", { name: /new passkey/i }));
    await user.type(screen.getByLabelText("Name"), "Temporary");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /new passkey/i }));
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });

  it("deletes the selected passkey and refreshes on success", async () => {
    const passkeys = [{ id: "key-1", name: "Laptop", createdAt: new Date("2025-01-01") }] as Parameters<typeof PasskeyManagement>[0]["passkeys"];
    render(<PasskeyManagement passkeys={passkeys} />);
    expect(screen.getByText("Laptop")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete passkey" }));
    expect(mocks.remove).toHaveBeenCalledWith({ id: "key-1" }, expect.any(Object));
    mocks.remove.mock.calls[0][1].onSuccess();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
});
