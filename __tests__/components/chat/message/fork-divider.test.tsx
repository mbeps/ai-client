import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ForkDivider } from "@/components/chat/message/fork-divider";
import type { ChatForkNode } from "@/types/chat/chat-fork";

const PARENT: ChatForkNode = {
  id: "parent-1",
  title: "Parent Chat",
  projectId: null,
  agentId: "agent-1",
  forkedFromChatId: null,
  forkedFromMessageId: null,
  forkGroupId: "grp-1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("ForkDivider", () => {
  it("renders parent link and View tree button", () => {
    const onOpen = vi.fn();
    render(<ForkDivider parentFork={PARENT} onOpenForksTab={onOpen} />);

    expect(screen.getByRole("link", { name: "Parent Chat" })).toHaveAttribute(
      "href",
      "/agents/agent-1/parent-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "View tree" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("renders graceful fallback when parent chat was deleted", () => {
    render(<ForkDivider parentFork={null} />);
    expect(screen.getByText("Forked here")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View tree" })).not.toBeInTheDocument();
  });
});
