import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareChatDialog } from "@/components/sharing/share-chat-dialog";

let mockIsMobile = false;

vi.mock("@/hooks/use-is-mobile", () => ({
  useIsMobile: () => mockIsMobile,
}));

vi.mock("@/components/sharing/sharing-panel", () => ({
  SharingPanel: ({ kind, id }: { kind: string; id: string }) => (
    <div data-testid="sharing-panel">
      {kind}:{id}
    </div>
  ),
}));

describe("ShareChatDialog", () => {
  beforeEach(() => {
    mockIsMobile = false;
  });

  it("renders a Dialog on desktop", () => {
    render(
      <ShareChatDialog
        chatId="chat-1"
        chatTitle="Project Plan"
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Share chat")).toBeInTheDocument();
    expect(screen.getByText("Project Plan")).toBeInTheDocument();
    expect(screen.getByTestId("sharing-panel")).toHaveTextContent(
      "chat:chat-1",
    );
  });

  it("renders a Drawer on mobile", () => {
    mockIsMobile = true;
    render(
      <ShareChatDialog
        chatId="chat-2"
        chatTitle="Mobile Chat"
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Share chat")).toBeInTheDocument();
    expect(screen.getByText("Mobile Chat")).toBeInTheDocument();
    expect(screen.getByTestId("sharing-panel")).toHaveTextContent(
      "chat:chat-2",
    );
  });
});
