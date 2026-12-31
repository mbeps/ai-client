import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChatInputToolbar } from "@/components/chat/input/chat-input-toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";

describe("ChatInputToolbar", () => {
  const baseProps = {
    thread: [],
    isMobile: false,
    hasNoModels: false,
    attachmentMenuContent: <div>Menu</div>,
    isLoading: false,
    onSend: vi.fn(),
    isSendDisabled: false,
    showReasoningSelector: false,
    reasoningEffort: "medium" as const,
    onReasoningEffortChange: vi.fn(),
    selectedModelName: "GPT-4o",
    chatModels: [],
    modelId: "gpt-4o",
    onModelChange: vi.fn(),
    isModelsLoading: false,
    isToolsPopoverOpen: false,
    onToolsPopoverOpenChange: vi.fn(),
    selectedToolsCount: 0,
    toolsPopoverContent: <div>Tools</div>,
    selectedKbs: new Set<string>(),
    selectedSkills: new Set<string>(),
    selectedTools: new Set<string>(),
    knowledgebases: [],
    skills: [],
    onToggleKb: vi.fn(),
    onToggleSkill: vi.fn(),
    onFileSelect: vi.fn(),
  };

  it("renders mobile drawer trigger and stop button when isMobile and isLoading are true", () => {
    const onStop = vi.fn();
    render(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          isMobile={true}
          isLoading={true}
          onStop={onStop}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /stop/i }));
    expect(onStop).toHaveBeenCalled();
  });

  it("renders the send control when approval mode is omitted", () => {
    const onToggleApprovalMode = vi.fn();
    render(
      <TooltipProvider>
        <ChatInputToolbar
          {...baseProps}
          onToggleApprovalMode={onToggleApprovalMode}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: /send/i })).toBeEnabled();
  });
});
