import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PanelTabBar } from "@/components/chat/panel-tab-bar";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ArtifactData } from "@/types/artifact/artifact-data";

const mdArtifact: ArtifactData = {
  id: "art-md",
  messageId: "msg-1",
  type: "markdown",
  title: "Project Plan",
  content: "# Plan",
};

const sheetArtifact: ArtifactData = {
  id: "art-sheet",
  messageId: "msg-2",
  type: "spreadsheet",
  title: "Budget",
  content: "[]",
};

const untitledArtifact: ArtifactData = {
  id: "art-untitled",
  messageId: "msg-3",
  type: "html",
  title: "",
  content: "<p>Hi</p>",
};

function renderTabBar(
  overrides: Partial<React.ComponentProps<typeof PanelTabBar>> = {},
) {
  const props: React.ComponentProps<typeof PanelTabBar> = {
    openTabs: [{ id: mdArtifact.id, kind: "artifact", artifact: mdArtifact }],
    activeTabId: mdArtifact.id,
    allArtifacts: [mdArtifact, sheetArtifact, untitledArtifact],
    onSelectTab: vi.fn(),
    onCloseTab: vi.fn(),
    onOpenArtifactTab: vi.fn(),
    onClosePanel: vi.fn(),
    ...overrides,
  };

  render(
    <TooltipProvider>
      <PanelTabBar {...props} />
    </TooltipProvider>,
  );

  return props;
}

describe("PanelTabBar", () => {
  it("renders open tabs, activates tab on click and keyboard, and closes single tab without selecting", () => {
    const props = renderTabBar({
      openTabs: [
        { id: mdArtifact.id, kind: "artifact", artifact: mdArtifact },
        {
          id: untitledArtifact.id,
          kind: "artifact",
          artifact: untitledArtifact,
        },
      ],
      activeTabId: mdArtifact.id,
    });

    const mdTab = screen.getByRole("tab", { name: /Project Plan/i });
    const untitledTab = screen.getByRole("tab", { name: /Artifact/i });

    expect(mdTab).toHaveAttribute("aria-selected", "true");
    expect(untitledTab).toHaveAttribute("aria-selected", "false");

    fireEvent.click(untitledTab);
    expect(props.onSelectTab).toHaveBeenCalledWith(untitledArtifact.id);

    fireEvent.keyDown(untitledTab, { key: "Enter" });
    expect(props.onSelectTab).toHaveBeenCalledWith(untitledArtifact.id);

    fireEvent.keyDown(untitledTab, { key: " " });
    expect(props.onSelectTab).toHaveBeenCalledWith(untitledArtifact.id);

    fireEvent.keyDown(untitledTab, { key: "Tab" });
    expect(props.onSelectTab).toHaveBeenCalledTimes(3);

    props.onSelectTab.mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: "Close Project Plan tab" }),
    );
    expect(props.onCloseTab).toHaveBeenCalledWith(mdArtifact.id);
    expect(props.onSelectTab).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close artifact" }));
    expect(props.onClosePanel).toHaveBeenCalledTimes(1);
  });

  it("calls onOpenNewTab when the + button is clicked", async () => {
    const user = userEvent.setup();
    const onOpenNewTab = vi.fn();
    renderTabBar({ onOpenNewTab });

    await user.click(screen.getByRole("button", { name: "New tab" }));

    expect(onOpenNewTab).toHaveBeenCalledTimes(1);
  });

  it("renders a New tab item with Close panel label when active", () => {
    renderTabBar({
      openTabs: [{ id: "new-tab", kind: "new" }],
      activeTabId: "new-tab",
    });

    expect(screen.getByRole("tab", { name: "New tab" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Close panel" }),
    ).toBeInTheDocument();
  });
});
