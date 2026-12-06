import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: vi.fn(async () => ({ ok: true, value: null })),
}));

import ToolsSettingsPage from "@/app/settings/tools/page";
import {
  groupToolsByCategory,
  INTERNAL_TOOL_CATALOGUE,
} from "@/config/tools";

describe("ToolsSettingsPage", () => {
  it("renders a card for every catalogued tool with human readable name and technical name", async () => {
    render(await ToolsSettingsPage());

    for (const tool of INTERNAL_TOOL_CATALOGUE) {
      expect(screen.getByText(tool.displayName)).toBeInTheDocument();
      expect(screen.getByText(tool.name)).toBeInTheDocument();
      expect(screen.getByText(tool.description)).toBeInTheDocument();
    }
  });

  it("shows a section per category with the right tool count", async () => {
    render(await ToolsSettingsPage());

    const groups = groupToolsByCategory();
    expect(groups.length).toBeGreaterThan(1);

    for (const [category, tools] of groups) {
      const heading = screen.getByRole("heading", { name: category });
      const section = heading.closest("section");
      expect(section).not.toBeNull();

      const count = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;
      // Scoped to the section: several categories can share the same count.
      expect(within(section as HTMLElement).getByText(count)).toBeInTheDocument();

      // Each tool belongs to exactly one section, so no tool name repeats
      // across sections and every tool appears somewhere.
      for (const tool of tools) {
        expect(
          within(section as HTMLElement).getByText(tool.name),
        ).toBeInTheDocument();
      }
    }
  });
});
