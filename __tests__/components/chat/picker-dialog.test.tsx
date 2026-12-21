import { fireEvent, render, screen } from "@testing-library/react";
import { Sparkles } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { PickerDialog } from "@/components/chat/picker-dialog";

describe("PickerDialog", () => {
  it("moves focus into the mobile picker when opened", () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    try {
      render(<PickerDialog title="Picker" trigger={<button>Open</button>}><input aria-label="Search" /></PickerDialog>);
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      expect(screen.getByRole("dialog")).toContainElement(document.activeElement);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    }
  });
  it("uses a drawer on mobile and a dialog on desktop", () => {
    const originalWidth = window.innerWidth;
    try {
      for (const [width, slot] of [[390, "drawer-content"], [1024, "dialog-content"]] as const) {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
        const { unmount } = render(
          <PickerDialog title="Responsive picker" trigger={<button type="button">Open</button>} />,
        );
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        expect(screen.getByRole("dialog")).toHaveAttribute("data-slot", slot);
        unmount();
      }
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    }
  });

  it("renders trigger and opens dialog on click", () => {
    render(
      <PickerDialog
        title="Test Picker"
        trigger={<button type="button">Open Picker</button>}
      >
        <div>Picker Content Body</div>
      </PickerDialog>,
    );

    expect(screen.queryByText("Picker Content Body")).toBeNull();
    fireEvent.click(screen.getByText("Open Picker"));
    expect(screen.getByText("Test Picker")).toBeDefined();
    expect(screen.getByText("Picker Content Body")).toBeDefined();
  });

  it("renders empty state when isEmpty is true", () => {
    render(
      <PickerDialog
        title="Empty Test Picker"
        isEmpty={true}
        manageAction={{ label: "Manage Resources", href: "/settings/test" }}
        emptyIcon={Sparkles}
        emptyTitle="Nothing available here"
        emptyAction={{
          label: "Go to settings",
          href: "/settings/test",
        }}
        trigger={<button type="button">Open Empty</button>}
      >
        <div>Hidden Body</div>
      </PickerDialog>,
    );

    fireEvent.click(screen.getByText("Open Empty"));
    expect(screen.getByText("Nothing available here")).toBeDefined();
    expect(screen.getByText("Go to settings")).toBeDefined();
    expect(screen.queryByText("Hidden Body")).toBeNull();
    expect(screen.getByRole("link", { name: "Manage Resources" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Nothing available here")).toBeNull();
  });

  it("renders manage link and custom extraActions in footer", () => {
    const handleClear = vi.fn();
    render(
      <PickerDialog
        title="Test with Footer"
        manageAction={{
          label: "Manage Resources",
          href: "/settings/resources",
        }}
        extraActions={
          <button type="button" onClick={handleClear}>
            Clear
          </button>
        }
        trigger={<button type="button">Open Footer</button>}
      >
        <div>Content</div>
      </PickerDialog>,
    );

    fireEvent.click(screen.getByText("Open Footer"));
    expect(screen.getByText("Manage Resources")).toBeDefined();
    expect(screen.getByText("Clear")).toBeDefined();

    fireEvent.click(screen.getByText("Clear"));
    expect(handleClear).toHaveBeenCalledTimes(1);
  });

  it("dismisses the picker", () => {
    const onOpenChange = vi.fn();
    render(<PickerDialog open onOpenChange={onOpenChange} title="Test Actions"><div>Content</div></PickerDialog>);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("respects controlled open state", () => {
    const handleOpenChange = vi.fn();
    const { rerender } = render(
      <PickerDialog
        open={false}
        onOpenChange={handleOpenChange}
        title="Controlled Picker"
      >
        <div>Controlled Body</div>
      </PickerDialog>,
    );

    expect(screen.queryByText("Controlled Body")).toBeNull();

    rerender(
      <PickerDialog
        open={true}
        onOpenChange={handleOpenChange}
        title="Controlled Picker"
      >
        <div>Controlled Body</div>
      </PickerDialog>,
    );

    expect(screen.getByText("Controlled Body")).toBeDefined();
  });
});
