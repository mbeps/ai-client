import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

const { mockToastInfo } = vi.hoisted(() => ({
  mockToastInfo: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { info: mockToastInfo },
}));

import { InteractiveUiCard } from "@/components/settings/interactive-ui-card";
import { groupInteractiveUiByCategory } from "@/config/interactive-ui-catalog-meta";
import type { InteractiveUiComponentInfo } from "@/types/config/interactive-ui-catalog-meta";

function findComponent(name: string) {
  const item = groupInteractiveUiByCategory()
    .flatMap(([, items]) => items)
    .find((entry) => entry.name === name);
  if (!item) {
    throw new Error(`Component ${name} not found`);
  }
  return item;
}

function StatefulCard({
  component,
}: {
  component: InteractiveUiComponentInfo;
}) {
  const [open, setOpen] = useState(false);
  return (
    <InteractiveUiCard
      component={component}
      showPreview={open}
      onTogglePreview={() => setOpen((prev) => !prev)}
    />
  );
}

describe("InteractiveUiCard", () => {
  it("renders metadata, slots badge, and prop chips with preview collapsed", () => {
    const stack = findComponent("Stack");
    render(<StatefulCard component={stack} />);

    expect(screen.getByText("Stack")).toBeInTheDocument();
    expect(screen.getByText(stack.description)).toBeInTheDocument();
    expect(screen.getByText("slots: default")).toBeInTheDocument();
    expect(screen.getByText(/direction\?:/)).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Preview" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("First")).not.toBeInTheDocument();
  });

  it("lazily mounts and unmounts the live preview when toggled", () => {
    const badge = findComponent("Badge");
    render(<StatefulCard component={badge} />);

    expect(screen.queryByText("slots:")).not.toBeInTheDocument();
    expect(screen.queryByText("Default")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(
      screen.getByRole("button", { name: "Hide preview" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Default")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide preview" }));
    expect(screen.queryByText("Default")).not.toBeInTheDocument();
  });

  it("shows a toast when an interactive preview button triggers sendChatMessage", async () => {
    const buttonComponent = findComponent("Button");
    render(<StatefulCard component={buttonComponent} />);

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Send follow-up" }));

    await vi.waitFor(() => {
      expect(mockToastInfo).toHaveBeenCalledWith(
        "Preview action: Explain this result further.",
      );
    });
  });
});
