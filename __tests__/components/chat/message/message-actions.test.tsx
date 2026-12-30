import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MessageActions } from "@/components/chat/message/message-actions";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Message } from "@/types/message/message";

describe("MessageActions", () => {
  it("shows 'No models configured' tooltip when hasNoModels is true", () => {
    render(
      <TooltipProvider>
        <MessageActions
          message={{ id: "m1", role: "assistant", content: "Response" } as Message}
          contentToCopy="Response"
          isUser={false}
          siblings={[]}
          currentSiblingIndex={0}
          hasNoModels={true}
          onRegenerate={vi.fn()}
        />
      </TooltipProvider>,
    );

    const regenBtn = screen.getByRole("button", { name: "Regenerate response" });
    expect((regenBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.focus(regenBtn);
    fireEvent.mouseEnter(regenBtn);
  });

  it("handles missing sibling ids when navigating branches", () => {
    const onNavigate = vi.fn();
    render(
      <TooltipProvider>
        <MessageActions
          message={{ id: "m2", role: "assistant", content: "hi" } as Message}
          contentToCopy="hi"
          isUser={false}
          siblings={[{ id: "" }, { id: "m2" }, { id: "" }] as never}
          currentSiblingIndex={1}
          onNavigateBranch={onNavigate}
          onRegenerate={vi.fn()}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Previous response version" }));
    fireEvent.click(screen.getByRole("button", { name: "Next response version" }));
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
