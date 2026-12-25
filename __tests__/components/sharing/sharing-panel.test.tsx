import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { SharingPanel } from "@/components/sharing/sharing-panel";
import type { ShareGrantee } from "@/types/actions/sharing/share-grantee";

const mockListShares = vi.fn();
const mockAddShare = vi.fn();
const mockUpdateShareRole = vi.fn();
const mockRemoveShare = vi.fn();

vi.mock("@/actions/sharing/list-shares", () => ({
  listShares: (...args: unknown[]) => mockListShares(...args),
}));

vi.mock("@/actions/sharing/add-share", () => ({
  addShare: (...args: unknown[]) => mockAddShare(...args),
}));

vi.mock("@/actions/sharing/update-share-role", () => ({
  updateShareRole: (...args: unknown[]) => mockUpdateShareRole(...args),
}));

vi.mock("@/actions/sharing/remove-share", () => ({
  removeShare: (...args: unknown[]) => mockRemoveShare(...args),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const granteeAlice: ShareGrantee = {
  granteeId: "user-alice",
  name: "Alice",
  email: "alice@example.com",
  role: "viewer",
};

const granteeBob: ShareGrantee = {
  granteeId: "user-bob",
  name: "Bob",
  email: "bob@example.com",
  role: "editor",
};

describe("SharingPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads and renders empty state when no shares exist", async () => {
    const user = userEvent.setup();
    mockListShares.mockResolvedValueOnce({ ok: true, value: [] });
    render(<SharingPanel kind="chat" id="chat-1" />);

    expect(
      await screen.findByText("Not shared with anyone yet."),
    ).toBeInTheDocument();
    expect(mockListShares).toHaveBeenCalledWith({ kind: "chat", id: "chat-1" });

    // Submitting with whitespace-only email does not call addShare
    const input = screen.getByRole("textbox", { name: "User email" });
    await user.type(input, "   ");
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(mockAddShare).not.toHaveBeenCalled();
  });

  it("shows error toast when loading shares fails", async () => {
    mockListShares.mockResolvedValueOnce({
      ok: false,
      error: { message: "Forbidden" },
    });
    render(<SharingPanel kind="chat" id="chat-1" />);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Forbidden");
    });

    mockListShares.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    render(<SharingPanel kind="chat" id="chat-2" />);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to load shares");
    });
  });

  it("adds a new share, updates an existing share on re-add, and handles add errors", async () => {
    const user = userEvent.setup();
    mockListShares.mockResolvedValueOnce({ ok: true, value: [granteeBob] });
    render(<SharingPanel kind="chat" id="chat-1" />);

    await screen.findByText("bob@example.com");

    mockAddShare.mockResolvedValueOnce({
      ok: true,
      value: granteeAlice,
    });
    await user.type(
      screen.getByRole("textbox", { name: "User email" }),
      "  Alice@Example.com  ",
    );
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(mockAddShare).toHaveBeenCalledWith({
        kind: "chat",
        id: "chat-1",
        email: "alice@example.com",
        role: "viewer",
      });
      expect(screen.getByText("alice@example.com")).toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith(
        "Shared with alice@example.com",
      );
    });

    // Re-add Alice as user (upsert path)
    await user.click(screen.getByRole("combobox", { name: "Role" }));
    await user.click(screen.getByRole("option", { name: "User" }));
    mockAddShare.mockResolvedValueOnce({
      ok: true,
      value: { ...granteeAlice, role: "user" },
    });
    await user.type(
      screen.getByRole("textbox", { name: "User email" }),
      "alice@example.com",
    );
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(mockAddShare).toHaveBeenLastCalledWith({
        kind: "chat",
        id: "chat-1",
        email: "alice@example.com",
        role: "user",
      });
    });

    // Failed add with custom and fallback message
    mockAddShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "No user found" },
    });
    await user.type(
      screen.getByRole("textbox", { name: "User email" }),
      "missing@example.com",
    );
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("No user found");
    });

    mockAddShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to share resource");
    });
  });

  it("updates grantee role and handles update errors", async () => {
    const user = userEvent.setup();
    mockListShares.mockResolvedValueOnce({
      ok: true,
      value: [granteeAlice, granteeBob],
    });
    render(<SharingPanel kind="chat" id="chat-1" />);

    await screen.findByText("alice@example.com");

    mockUpdateShareRole.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(
      screen.getByRole("combobox", { name: "Role for alice@example.com" }),
    );
    await user.click(screen.getByRole("option", { name: "Editor" }));

    await waitFor(() => {
      expect(mockUpdateShareRole).toHaveBeenCalledWith({
        kind: "chat",
        id: "chat-1",
        granteeId: "user-alice",
        role: "editor",
      });
      expect(toast.success).toHaveBeenCalledWith("Role updated");
    });

    mockUpdateShareRole.mockResolvedValueOnce({
      ok: false,
      error: { message: "Forbidden" },
    });
    await user.click(
      screen.getByRole("combobox", { name: "Role for alice@example.com" }),
    );
    await user.click(screen.getByRole("option", { name: "Viewer" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Forbidden");
    });

    mockUpdateShareRole.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(
      screen.getByRole("combobox", { name: "Role for alice@example.com" }),
    );
    await user.click(screen.getByRole("option", { name: "User" }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to update role");
    });
  });

  it("removes a grantee and handles removal errors", async () => {
    const user = userEvent.setup();
    mockListShares.mockResolvedValueOnce({ ok: true, value: [granteeAlice] });
    render(<SharingPanel kind="chat" id="chat-1" />);

    const removeBtn = await screen.findByRole("button", {
      name: "Remove alice@example.com",
    });

    mockRemoveShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "Cannot remove" },
    });
    await user.click(removeBtn);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Cannot remove");
    });

    mockRemoveShare.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(removeBtn);
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Failed to remove share");
    });

    mockRemoveShare.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(removeBtn);
    await waitFor(() => {
      expect(mockRemoveShare).toHaveBeenLastCalledWith({
        kind: "chat",
        id: "chat-1",
        granteeId: "user-alice",
      });
      expect(toast.success).toHaveBeenCalledWith("Access removed");
      expect(
        screen.getByText("Not shared with anyone yet."),
      ).toBeInTheDocument();
    });
  });
});
