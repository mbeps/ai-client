import { render } from "@testing-library/react";
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatInputToolbar } from "@/components/chat/input/chat-input-toolbar";
import * as toolApproval from "@/config/tool-approval";

vi.mock("@/components/chat/attachments-menu", () => ({
  AttachmentsMenu: () => null,
}));
vi.mock("@/components/chat/context-usage-pill", () => ({
  ContextUsagePill: () => null,
}));
vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: () => null,
}));
vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ReasoningEffortSelector: () => null,
  ReasoningEffortSlider: () => null,
  supportsReasoningEffort: () => false,
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: any) => any) =>
    selector({
      userSettings: {
        internalToolApprovals: '{"web_search":"auto"}',
        memoryEnabled: false,
      },
      memories: [],
    }),
}));

describe("ChatInputToolbar memoization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not re-parse internalToolApprovals on input keystrokes", () => {
    const parseSpy = vi.spyOn(toolApproval, "parseInternalToolApprovals");
    const baseProps = {
      isMobile: false,
      hasNoModels: false,
      servers: [],
      fileInputRef: createRef<HTMLInputElement>(),
      selectedServerIds: new Set<string>(),
      selectedTools: new Set<string>(["internal:tool:manage_artifact"]),
      toggleTool: vi.fn(),
      handleBulkSelect: vi.fn(),
      knowledgebases: [],
      selectedKbs: new Set<string>(),
      handleToggleKb: vi.fn(),
      skills: [],
      selectedSkills: new Set<string>(),
      handleToggleSkill: vi.fn(),
      prompts: [],
      mcpPrompts: [],
      selectedPromptIds: new Set<string>(),
      handleTogglePrompt: vi.fn(),
      handleClearPrompts: vi.fn(),
      supportsVision: true,
      supportsTools: true,
      subagentsEnabled: false,
      handleOpenSubagents: vi.fn(),
      modelId: "gpt-4o",
      setModelId: vi.fn(),
      thread: [],
      selectedModelObj: null,
      input: "h",
      attachments: [],
      selectedSkillTokens: 0,
      availableSkillCount: 0,
      onSend: vi.fn(),
      isSendDisabled: false,
    };

    const { rerender } = render(<ChatInputToolbar {...baseProps} />);
    expect(parseSpy).toHaveBeenCalledTimes(1);

    rerender(<ChatInputToolbar {...baseProps} input="he" />);
    rerender(<ChatInputToolbar {...baseProps} input="hel" />);
    expect(parseSpy).toHaveBeenCalledTimes(1);
  });
});
