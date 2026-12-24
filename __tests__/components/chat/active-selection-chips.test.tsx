import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActiveSelectionChips } from "@/components/chat/input/active-selection-chips";

describe("ActiveSelectionChips", () => {
  it("renders null when nothing is selected", () => {
    const { container } = render(
      <ActiveSelectionChips
        selectedAssistant={null}
        selectedPrompts={[]}
        selectedKbs={new Set()}
        knowledgebases={[]}
        selectedSkills={new Set()}
        skills={[]}
        onRemoveAssistant={vi.fn()}
        onRemovePrompt={vi.fn()}
        onRemoveKb={vi.fn()}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("renders clickable links for assistant with id, prompt, skill, and kb chips", () => {
    render(
      <ActiveSelectionChips
        selectedAssistant={{ id: "a-1", name: "Reviewer" }}
        selectedPrompts={[
          {
            id: "p-1",
            title: "Summarize",
            shortcut: "sum",
            content: "x",
            updatedAt: new Date(),
            isMcp: false,
          } as any,
          {
            id: "mcp:srv:run",
            title: "run",
            shortcut: "run",
            name: "run",
            sourceServer: "srv",
            serverId: "srv",
            serverName: "srv",
            isMcp: true,
          } as any,
        ]}
        selectedKbs={new Set(["kb-1"])}
        knowledgebases={[
          {
            id: "kb-1",
            userId: "u1",
            name: "Docs",
            documentCount: 1,
            indexStatus: "ready",
            createdAt: new Date(),
            updatedAt: new Date(),
          } as any,
        ]}
        selectedSkills={new Set(["sk-1"])}
        skills={[
          {
            id: "sk-1",
            name: "writing-code",
            displayName: "Writing Code",
            content: "",
            enabled: true,
          } as any,
        ]}
        onRemoveAssistant={vi.fn()}
        onRemovePrompt={vi.fn()}
        onRemoveKb={vi.fn()}
        onRemoveSkill={vi.fn()}
      />,
    );

    expect(screen.getByRole("link", { name: "@Reviewer" })).toHaveAttribute(
      "href",
      "/agents/a-1",
    );
    expect(screen.getByRole("link", { name: "@Reviewer" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByRole("link", { name: "/sum" })).toHaveAttribute(
      "href",
      "/settings/prompts/p-1",
    );
    expect(screen.getByRole("link", { name: "/sum" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByRole("link", { name: "/writing-code" })).toHaveAttribute(
      "href",
      "/settings/skills/sk-1",
    );
    expect(screen.getByRole("link", { name: "/writing-code" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute(
      "href",
      "/knowledgebases/kb-1",
    );
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByText("/run")).toBeInTheDocument();
  });

  it("renders plain text assistant chip when id is absent", () => {
    render(
      <ActiveSelectionChips
        selectedAssistant={{ name: "Helper" }}
        selectedKbs={new Set()}
        knowledgebases={[]}
        onRemoveAssistant={vi.fn()}
        onRemovePrompt={vi.fn()}
        onRemoveKb={vi.fn()}
      />,
    );

    expect(screen.getByText("@Helper")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "@Helper" })).not.toBeInTheDocument();
  });
});
