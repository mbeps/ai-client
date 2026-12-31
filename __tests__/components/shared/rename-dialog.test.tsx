import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RenameDialog } from "@/components/shared/rename-dialog";

describe("RenameDialog", () => {
  it("validates a blank name and does not call confirm for an unchanged name", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<RenameDialog isOpen initialValue="Original" onClose={onClose} onConfirm={onConfirm} />);
    const input = screen.getByRole("textbox", { name: "Name" });
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "" } });
    await user.click(save);
    expect(await screen.findByText(/required|at least/i)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Original" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([true, false, new Error("Unavailable")])("keeps failed drafts and disables dismissal during save (%j)", async (outcome) => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<boolean>();
    const onConfirm = vi.fn(() => pending.promise);
    const onClose = vi.fn();
    render(<RenameDialog isOpen initialValue="Original" onClose={onClose} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Updated" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith("Updated");
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      if (outcome instanceof Error) pending.reject(outcome);
      else pending.resolve(outcome);
    });
    expect(onClose).toHaveBeenCalledTimes(outcome === true ? 1 : 0);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("reinitializes the form to the new entity name when reopened", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(<RenameDialog isOpen initialValue="First" onClose={onClose} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsaved" } });
    rerender(<RenameDialog isOpen={false} initialValue="First" onClose={onClose} onConfirm={onConfirm} />);
    rerender(<RenameDialog isOpen initialValue="Second" onClose={onClose} onConfirm={onConfirm} />);
    expect(screen.getByRole("textbox")).toHaveValue("Second");
    const user = userEvent.setup();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
