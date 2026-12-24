import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ForkOriginBar } from "@/components/chat/fork-origin-bar";
import type { ChatForkNode } from "@/types/chat/chat-fork";

const PARENT: ChatForkNode = {
  id: "parent-1",
  title: "Original Chat",
  projectId: null,
  agentId: null,
  forkedFromChatId: null,
  forkedFromMessageId: null,
  forkGroupId: "grp-1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("ForkOriginBar", () => {
  it("links to the parent chat and triggers onOpenForksTab", () => {
    const onOpen = vi.fn();
    render(<ForkOriginBar parentFork={PARENT} onOpenForksTab={onOpen} />);

    expect(screen.getByRole("link", { name: "Original Chat" })).toHaveAttribute(
      "href",
      "/chats/parent-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "View tree" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows fallback text when parentFork is null", () => {
    render(<ForkOriginBar parentFork={null} onOpenForksTab={vi.fn()} />);
    expect(screen.getByText("original chat")).toBeInTheDocument();
  });
});
