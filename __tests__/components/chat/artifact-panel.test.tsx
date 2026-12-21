import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("katex/dist/katex.min.css", () => ({}));

import { ArtifactPanel } from "@/components/chat/artifact-panel";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ArtifactData } from "@/types/artifact/artifact-data";

const mockArtifact: ArtifactData = {
  id: "art-1",
  messageId: "msg-1",
  type: "markdown",
  title: "Test Plan",
  content: "# Hello world",
};

describe("ArtifactPanel", () => {
  it("renders action buttons with aria-labels and no native title attributes", () => {
    render(
      <TooltipProvider>
        <ArtifactPanel
          artifact={mockArtifact}
          isOpen={true}
          onClose={vi.fn()}
          artifacts={[mockArtifact]}
          currentIndex={0}
        />
      </TooltipProvider>,
    );

    const copyBtn = screen.getByRole("button", { name: "Copy content" });
    const downloadBtn = screen.getByRole("button", { name: "Download file" });
    const closeBtn = screen.getByRole("button", { name: "Close artifact" });

    expect(copyBtn).toBeInTheDocument();
    expect(downloadBtn).toBeInTheDocument();
    expect(closeBtn).toBeInTheDocument();

    expect(copyBtn.getAttribute("title")).toBeNull();
    expect(downloadBtn.getAttribute("title")).toBeNull();
    expect(closeBtn.getAttribute("title")).toBeNull();
  });

  it("renders navigation buttons when multiple artifacts are provided", () => {
    const secondArtifact: ArtifactData = {
      ...mockArtifact,
      id: "art-2",
      title: "Second Artifact",
    };

    render(
      <TooltipProvider>
        <ArtifactPanel
          artifact={mockArtifact}
          isOpen={true}
          onClose={vi.fn()}
          artifacts={[mockArtifact, secondArtifact]}
          currentIndex={0}
          onNavigate={vi.fn()}
        />
      </TooltipProvider>,
    );

    const prevBtn = screen.getByRole("button", { name: "Previous artifact" });
    const nextBtn = screen.getByRole("button", { name: "Next artifact" });

    expect(prevBtn).toBeInTheDocument();
    expect(nextBtn).toBeInTheDocument();

    expect(prevBtn.getAttribute("title")).toBeNull();
    expect(nextBtn.getAttribute("title")).toBeNull();
  });

  it("renders amber disclaimer and 'Go to latest' button when viewing previous canvas version", () => {
    const secondArtifact: ArtifactData = {
      ...mockArtifact,
      id: "art-2",
      title: "Second Artifact",
    };
    const onNavigate = vi.fn();

    render(
      <TooltipProvider>
        <ArtifactPanel
          artifact={mockArtifact}
          isOpen={true}
          onClose={vi.fn()}
          artifacts={[mockArtifact, secondArtifact]}
          currentIndex={0}
          onNavigate={onNavigate}
        />
      </TooltipProvider>,
    );

    expect(
      screen.getByText(
        "This canvas is read-only. Only the latest canvas can be edited.",
      ),
    ).toBeInTheDocument();

    const goToLatestBtn = screen.getByRole("button", { name: "Go to latest" });
    expect(goToLatestBtn).toBeInTheDocument();
    goToLatestBtn.click();
    expect(onNavigate).toHaveBeenCalledWith(1);
  });

  it("does NOT render amber disclaimer when viewing the latest canvas version", () => {
    const secondArtifact: ArtifactData = {
      ...mockArtifact,
      id: "art-2",
      title: "Second Artifact",
    };

    render(
      <TooltipProvider>
        <ArtifactPanel
          artifact={secondArtifact}
          isOpen={true}
          onClose={vi.fn()}
          artifacts={[mockArtifact, secondArtifact]}
          currentIndex={1}
          onNavigate={vi.fn()}
        />
      </TooltipProvider>,
    );

    expect(
      screen.queryByText(
        "This canvas is read-only. Only the latest canvas can be edited.",
      ),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Go to latest" }),
    ).toBeNull();
  });

  it("renders PanelTabBar and hides chevron navigation in tabbed mode", () => {
    const secondArtifact: ArtifactData = {
      ...mockArtifact,
      id: "art-2",
      type: "spreadsheet",
      title: "Budget Sheet",
    };
    const onSelectTab = vi.fn();
    const onCloseTab = vi.fn();
    const onOpenArtifactTab = vi.fn();
    const onClose = vi.fn();

    render(
      <TooltipProvider>
        <ArtifactPanel
          artifact={mockArtifact}
          isOpen={true}
          onClose={onClose}
          artifacts={[mockArtifact, secondArtifact]}
          currentIndex={0}
          openTabs={[
            { id: mockArtifact.id, kind: "artifact", artifact: mockArtifact },
          ]}
          activeTabId={mockArtifact.id}
          onSelectTab={onSelectTab}
          onCloseTab={onCloseTab}
          onOpenArtifactTab={onOpenArtifactTab}
        />
      </TooltipProvider>,
    );

    expect(
      screen.getByRole("tablist", { name: "Open canvas tabs" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Test Plan/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Previous artifact" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Next artifact" })).toBeNull();

    screen.getByRole("tab", { name: /Test Plan/i }).click();
    expect(onSelectTab).toHaveBeenCalledWith("art-1");

    screen.getByRole("button", { name: "Close Test Plan tab" }).click();
    expect(onCloseTab).toHaveBeenCalledWith("art-1");

    screen.getByRole("button", { name: "Go to latest" }).click();
    expect(onOpenArtifactTab).toHaveBeenCalledWith("art-2");

    screen.getByRole("button", { name: "Close artifact" }).click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
