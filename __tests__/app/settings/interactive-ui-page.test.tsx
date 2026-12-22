import { fireEvent, render, screen, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import InteractiveUiSettingsPage from "@/app/settings/interactive-ui/page";
import { InteractiveUiCatalog } from "@/components/settings/interactive-ui-catalog";
import {
  getInteractiveUiActions,
  groupInteractiveUiByCategory,
} from "@/config/interactive-ui-catalog-meta";
import { generativeUICatalog } from "@/lib/generative-ui/catalog";

function withNuqs(ui: ReactNode) {
  return <NuqsTestingAdapter>{ui}</NuqsTestingAdapter>;
}

describe("InteractiveUiSettingsPage", () => {
  it("renders every catalogued component, usage note, and category counts", async () => {
    render(withNuqs(await InteractiveUiSettingsPage()));

    expect(
      screen.getByRole("heading", { name: "Interactive UI" }),
    ).toBeInTheDocument();
    expect(screen.getByText("How Interactive UI is rendered")).toBeInTheDocument();

    const groups = groupInteractiveUiByCategory();
    for (const [category, components] of groups) {
      const heading = screen.getByRole("heading", { name: category });
      const section = heading.closest("section");
      expect(section).not.toBeNull();

      expect(
        within(section as HTMLElement).getByText(
          `${components.length} components`,
        ),
      ).toBeInTheDocument();

      for (const component of components) {
        expect(
          within(section as HTMLElement).getByText(component.name),
        ).toBeInTheDocument();
      }
    }

    for (const name of generativeUICatalog.componentNames) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
  });

  it("renders the Supported Actions section with sendChatMessage", async () => {
    render(withNuqs(await InteractiveUiSettingsPage()));

    const actionsHeading = screen.getByRole("heading", {
      name: "Supported Actions",
    });
    const section = actionsHeading.closest("section");
    expect(section).not.toBeNull();

    for (const action of getInteractiveUiActions()) {
      expect(
        within(section as HTMLElement).getByText(action.name),
      ).toBeInTheDocument();
      expect(
        within(section as HTMLElement).getByText(action.description),
      ).toBeInTheDocument();
    }
  });

  it("toggles previews for all UI entries via Show all / Hide all previews", async () => {
    render(withNuqs(await InteractiveUiSettingsPage()));

    const toggleAll = screen.getByRole("button", {
      name: "Show all previews",
    });
    expect(toggleAll).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryAllByRole("button", { name: "Hide preview" })).toHaveLength(
      0,
    );

    fireEvent.click(toggleAll);
    expect(
      screen.getByRole("button", { name: "Hide all previews" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("button", { name: "Hide preview" })).toHaveLength(
      generativeUICatalog.componentNames.length,
    );

    // Collapsing a single card flips the global button back to Show all previews.
    fireEvent.click(screen.getAllByRole("button", { name: "Hide preview" })[0]);
    expect(
      screen.getByRole("button", { name: "Show all previews" }),
    ).toHaveAttribute("aria-pressed", "false");

    // Re-expand all, then hide all.
    fireEvent.click(screen.getByRole("button", { name: "Show all previews" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide all previews" }));
    expect(screen.queryAllByRole("button", { name: "Hide preview" })).toHaveLength(
      0,
    );
  });

  it("expands a single card preview from the collapsed state", async () => {
    render(withNuqs(await InteractiveUiSettingsPage()));

    const previewButtons = screen.getAllByRole("button", { name: "Preview" });
    expect(previewButtons[0]).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(previewButtons[0]);
    expect(
      screen.getAllByRole("button", { name: "Hide preview" }),
    ).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Show all previews" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("handles singular counts and empty groups cleanly", () => {
    const groups = groupInteractiveUiByCategory();
    const firstItem = groups[0][1][0];
    const [firstAction] = getInteractiveUiActions();

    const { rerender } = render(
      withNuqs(
        <InteractiveUiCatalog
          groups={[["Layout", [firstItem]]]}
          actions={[
            {
              ...firstAction,
              params: [
                ...firstAction.params,
                { name: "context", type: "string", required: false },
              ],
            },
          ]}
        />,
      ),
    );
    expect(screen.getByText("1 component")).toBeInTheDocument();
    expect(screen.getByText("1 action")).toBeInTheDocument();
    expect(screen.getByText(/context\?:/)).toBeInTheDocument();

    rerender(withNuqs(<InteractiveUiCatalog groups={[]} actions={[]} />));
    expect(
      screen.getByRole("button", { name: "Show all previews" }),
    ).toHaveAttribute("aria-pressed", "false");
  });
});
