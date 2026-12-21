import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ForksPanel } from "@/components/chat/forks-panel";
import type { ChatForkNode } from "@/types/chat/chat-fork";

function makeNode(
  overrides: Partial<ChatForkNode> & { id: string },
): ChatForkNode {
  return {
    title: `Chat ${overrides.id}`,
    projectId: null,
    agentId: null,
    forkedFromChatId: null,
    forkedFromMessageId: null,
    forkGroupId: "grp-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("ForksPanel", () => {
  it("renders loading state", () => {
    render(
      <ForksPanel
        currentChatId="root"
        forks={[]}
        isLoading
        error={null}
        onRetry={vi.fn()}
        onDuplicateChat={vi.fn()}
      />,
    );
    expect(screen.getByText("Loading fork tree...")).toBeInTheDocument();
  });

  it("renders error state and calls onRetry", () => {
    const onRetry = vi.fn();
    render(
      <ForksPanel
        currentChatId="root"
        forks={[]}
        isLoading={false}
        error="Database error"
        onRetry={onRetry}
        onDuplicateChat={vi.fn()}
      />,
    );
    expect(screen.getByText("Database error")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders empty state for a standalone chat and calls onDuplicateChat", () => {
    const onDuplicate = vi.fn();
    render(
      <ForksPanel
        currentChatId="root"
        forks={[makeNode({ id: "root", title: "Solo Chat" })]}
        isLoading={false}
        error={null}
        onRetry={vi.fn()}
        onDuplicateChat={onDuplicate}
      />,
    );
    expect(screen.getByText("No forks yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /duplicate chat/i }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
  });

  it("renders multi-level VS Code tree with expand/collapse and active highlight", () => {
    const root = makeNode({ id: "root", title: "Root Chat" });
    const child = makeNode({
      id: "child",
      title: "Child Fork",
      forkedFromChatId: "root",
      projectId: "proj-1",
    });
    const grand = makeNode({
      id: "grand",
      title: "Grandchild Fork",
      forkedFromChatId: "child",
    });

    render(
      <ForksPanel
        currentChatId="grand"
        forks={[root, child, grand]}
        isLoading={false}
        error={null}
        onRetry={vi.fn()}
        onDuplicateChat={vi.fn()}
      />,
    );

    expect(screen.getByRole("tree", { name: "Fork lineage tree" })).toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();
    expect(screen.getByText("Root Chat").closest("a")).toHaveAttribute(
      "href",
      "/chats/root",
    );
    expect(screen.getByText("Child Fork").closest("a")).toHaveAttribute(
      "href",
      "/projects/proj-1/child",
    );
    expect(screen.getByText("Grandchild Fork")).toBeInTheDocument();

    const collapseButtons = screen.getAllByRole("button", {
      name: "Collapse branch",
    });
    fireEvent.click(collapseButtons[0]);
    expect(screen.queryByText("Child Fork")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expand branch" }));
    expect(screen.getByText("Child Fork")).toBeInTheDocument();
  });

  it("disables Duplicate button while duplicating", () => {
    render(
      <ForksPanel
        currentChatId="root"
        forks={[makeNode({ id: "root" })]}
        isLoading={false}
        error={null}
        onRetry={vi.fn()}
        onDuplicateChat={vi.fn()}
        isDuplicating
      />,
    );
    expect(screen.getByRole("button", { name: /^duplicate$/i })).toBeDisabled();
  });
});
