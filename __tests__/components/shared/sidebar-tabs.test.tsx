import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";

const ITEMS = [
  { value: "models", label: "Models" },
  { value: "defaults", label: "Defaults" },
];

describe("SidebarTabs", () => {
  it("requires a controlled sidebar tabs root", () => {
    expect(() => render(<SidebarTabsList items={ITEMS} />)).toThrow(
      "SidebarTabsList must be used inside SidebarTabs",
    );
  });

  it.each(["models", "missing"])("closes across the breakpoint without changing %s or its draft", async (value) => {
    const onChange = vi.fn();
    const events = new EventTarget();
    const media = {
      ...window.matchMedia("(min-width: 48rem)"),
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    };
    const matchMedia = vi.spyOn(window, "matchMedia").mockReturnValue(media);

    try {
      render(
        <SidebarTabs value={value} onValueChange={onChange}>
          <SidebarTabsList items={ITEMS} />
          <SidebarTabsContent value={value}>
            <input aria-label="Draft" />
          </SidebarTabsContent>
        </SidebarTabs>,
      );
      const draft = screen.getByRole("textbox", { name: "Draft" });
      fireEvent.change(draft, { target: { value: "Unsaved" } });
      const trigger = screen.getByRole("button", {
        name: value === "models" ? "Models" : "Sections",
      });
      const tab = screen.getByRole("tab", { name: "Models" });
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      const drawer = screen.getByRole("dialog", { name: "Sections" });

      act(() => {
        media.matches = true;
        events.dispatchEvent(new Event("change"));
      });

      // jsdom does not finish Vaul's exit animation.
      fireEvent(
        drawer,
        Object.assign(new Event("animationend"), {
          animationName: getComputedStyle(drawer).animationName,
        }),
      );
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Draft")).toBe(draft);
      expect(draft).toHaveValue("Unsaved");
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      if (value === "models") await waitFor(() => expect(tab).toHaveFocus());
    } finally {
      matchMedia.mockRestore();
    }
  });

  it("uses the same panel and selection for the rail and drawer", () => {
    const onChange = vi.fn();

    function Settings() {
      const [value, setValue] = useState("models");
      return (
        <SidebarTabs
          value={value}
          onValueChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        >
          <SidebarTabsList items={ITEMS} />
          <SidebarTabsContent value="models">
            <input aria-label="Draft" />
          </SidebarTabsContent>
          <SidebarTabsContent value="defaults">
            Default settings
          </SidebarTabsContent>
        </SidebarTabs>
      );
    }

    render(<Settings />);
    const draft = screen.getByRole("textbox", { name: "Draft" });
    const trigger = screen.getByRole("button", { name: "Models" });
    fireEvent.click(trigger);
    const drawer = screen.getByRole("dialog", { name: "Sections" });
    const current = within(drawer).getByRole("button", { name: "Models" });
    expect(current).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Draft")).toBe(draft);

    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Models" }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Defaults" }),
    );
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("defaults");
    expect(screen.getByText("Default settings")).toBeVisible();
    expect(trigger).toHaveTextContent("Defaults");
  });

  it("offers valid destinations without changing an unknown selection", () => {
    const onChange = vi.fn();
    render(
      <SidebarTabs value="missing" onValueChange={onChange}>
        <SidebarTabsList items={ITEMS} />
      </SidebarTabs>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Sections" }));
    const drawer = screen.getByRole("dialog", { name: "Sections" });
    expect(within(drawer).getByRole("button", { name: "Models" })).not.toHaveAttribute(
      "aria-current",
    );
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("sets tabindex=0 on the active tab and -1 on inactive tabs on initial render (C10-02)", () => {
    render(
      <SidebarTabs value="defaults" onValueChange={vi.fn()}>
        <SidebarTabsList items={ITEMS} />
      </SidebarTabs>,
    );

    expect(screen.getByRole("tab", { name: "Defaults" })).toHaveAttribute(
      "tabindex",
      "0",
    );
    expect(screen.getByRole("tab", { name: "Models" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });
});
