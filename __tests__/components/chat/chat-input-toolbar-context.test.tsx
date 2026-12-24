import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import {
  formatActiveCanvasSection,
  formatProjectMemoriesSection,
  formatUserMemoriesSection,
} from "@/lib/chat/build-system-prompt";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import type { Message } from "@/types/message/message";

const capturedPillProps = vi.hoisted(() => ({
  latest: null as null | Record<string, unknown>,
}));

const storeState = vi.hoisted(() => ({
  memories: [] as Array<{
    id: string;
    content: string;
    projectId?: string | null;
  }>,
  projects: [] as Array<{
    id: string;
    memoryEnabled?: boolean;
    autoSaveMemory?: boolean;
  }>,
  userSettings: {
    memoryEnabled: true,
    internalToolApprovals: null as string | null,
  },
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: typeof storeState) => unknown) =>
    selector(storeState),
}));

vi.mock("@/components/chat/context-usage-pill", () => ({
  ContextUsagePill: (props: Record<string, unknown>) => {
    capturedPillProps.latest = props;
    return <div data-testid="context-usage-pill" />;
  },
}));

vi.mock("@/components/chat/attachments-menu", () => ({
  AttachmentsMenu: () => null,
}));
vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: () => null,
}));
vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: () => null,
}));
vi.mock("@/components/chat/prompt-picker", () => ({
  PromptPicker: () => null,
}));
vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ReasoningEffortSelector: () => null,
}));

import { ChatInputToolbar } from "@/components/chat/input/chat-input-toolbar";
import type { ChatInputToolbarProps } from "@/types/components/chat/input/chat-input-toolbar";

function makeBaseProps(
  overrides: Partial<ChatInputToolbarProps> = {},
): ChatInputToolbarProps {
  return {
    minimalMode: false,
    handleAddAttachments: vi.fn(),
    isUploading: false,
    servers: [],
    selectedServerIds: new Set(),
    selectedTools: new Set(),
    toggleTool: vi.fn(),
    handleBulkSelect: vi.fn(),
    knowledgebases: [],
    selectedKbs: new Set(),
    handleToggleKb: vi.fn(),
    skills: [],
    selectedSkills: new Set(),
    handleToggleSkill: vi.fn(),
    prompts: [],
    mcpPrompts: [],
    selectedPromptIds: new Set(),
    handleTogglePrompt: vi.fn(),
    handleClearPrompts: vi.fn(),
    supportsVision: true,
    supportsTools: true,
    subagentsEnabled: false,
    handleOpenSubagents: vi.fn(),
    modelId: "gpt-4o",
    setModelId: vi.fn(),
    thread: [],
    selectedModelObj: { contextWindow: 128_000, capTools: true },
    input: "",
    attachments: [],
    selectedSkillTokens: 0,
    availableSkillCount: 0,
    onSend: vi.fn(),
    isSendDisabled: false,
    ...overrides,
  };
}

describe("ChatInputToolbar context token parity wiring", () => {
  beforeEach(() => {
    capturedPillProps.latest = null;
    storeState.memories = [];
    storeState.projects = [];
    storeState.userSettings = {
      memoryEnabled: true,
      internalToolApprovals: null,
    };
  });

  it("computes memoryTokens and activeCanvasTokens matching server formatting", () => {
    storeState.memories = [
      { id: "m1", content: "Prefers <TypeScript> over JS" },
      { id: "m2", content: "Uses dark mode" },
    ];

    const artifact = {
      id: "art-1",
      title: "Architecture Spec",
      type: "markdown" as const,
      content: "# System Overview\nDetailed notes here.",
    };

    const thread: Message[] = [
      {
        id: "msg-1",
        role: "assistant",
        content: "Created your canvas.",
        createdAt: Date.now(),
        metadata: JSON.stringify({
          toolResults: [
            {
              toolCallId: "tc-1",
              toolName: "manage_artifact",
              result: { artifact },
            },
          ],
        }),
      },
    ];

    render(<ChatInputToolbar {...makeBaseProps({ thread })} />);

    const expectedMemoryTokens = estimateTokens(
      formatUserMemoriesSection(
        ["Prefers <TypeScript> over JS", "Uses dark mode"],
        true,
        false,
      ),
    );
    const expectedCanvasTokens = estimateTokens(
      formatActiveCanvasSection([artifact]),
    );

    expect(capturedPillProps.latest?.memoryTokens).toBe(expectedMemoryTokens);
    expect(capturedPillProps.latest?.activeCanvasTokens).toBe(
      expectedCanvasTokens,
    );
    expect(expectedMemoryTokens).toBeGreaterThan(0);
    expect(expectedCanvasTokens).toBeGreaterThan(0);
  });

  it("reports 0 memoryTokens when memoryEnabled is false", () => {
    storeState.memories = [{ id: "m1", content: "Remember this" }];
    storeState.userSettings = {
      memoryEnabled: false,
      internalToolApprovals: null,
    };

    render(<ChatInputToolbar {...makeBaseProps()} />);

    expect(capturedPillProps.latest?.memoryTokens).toBe(0);
  });

  it("reports 0 memoryTokens and activeCanvasTokens in minimalMode", () => {
    storeState.memories = [{ id: "m1", content: "Remember this" }];

    render(<ChatInputToolbar {...makeBaseProps({ minimalMode: true })} />);

    expect(capturedPillProps.latest?.memoryTokens).toBe(0);
    expect(capturedPillProps.latest?.activeCanvasTokens).toBe(0);
  });

  it("estimates memoryTokens using only the first 20 memories", () => {
    storeState.memories = Array.from({ length: 50 }, (_, i) => ({
      id: `m-${i + 1}`,
      content: `Memory item #${i + 1}`,
    }));

    render(<ChatInputToolbar {...makeBaseProps()} />);

    const expectedFirst20 = estimateTokens(
      formatUserMemoriesSection(
        storeState.memories.slice(0, 20).map((m) => m.content),
        true,
        false,
      ),
    );
    const all50 = estimateTokens(
      formatUserMemoriesSection(
        storeState.memories.map((m) => m.content),
        true,
        false,
      ),
    );

    expect(capturedPillProps.latest?.memoryTokens).toBe(expectedFirst20);
    expect(expectedFirst20).toBeLessThan(all50);
  });

  it("includes project memories for the active projectId and excludes other projects", () => {
    storeState.memories = [
      { id: "g1", content: "Global pref", projectId: null },
      { id: "p1", content: "Alpha fact", projectId: "proj-alpha" },
      { id: "p2", content: "Beta secret", projectId: "proj-beta" },
    ];

    render(<ChatInputToolbar {...makeBaseProps({ projectId: "proj-alpha" })} />);

    const expected = estimateTokens(
      `${formatUserMemoriesSection(["Global pref"], false, true)}\n\n---\n\n${formatProjectMemoriesSection(["Alpha fact"], true)}`,
    );
    expect(capturedPillProps.latest?.memoryTokens).toBe(expected);

    render(<ChatInputToolbar {...makeBaseProps({ projectId: null })} />);
    expect(capturedPillProps.latest?.memoryTokens).toBe(
      estimateTokens(formatUserMemoriesSection(["Global pref"], true, false)),
    );
  });

  it("reports 0 memoryTokens when active project has memoryEnabled set to false", () => {
    storeState.memories = [
      { id: "g1", content: "Global pref", projectId: null },
      { id: "p1", content: "Alpha fact", projectId: "proj-off" },
    ];
    storeState.projects = [{ id: "proj-off", memoryEnabled: false }];

    render(<ChatInputToolbar {...makeBaseProps({ projectId: "proj-off" })} />);

    expect(capturedPillProps.latest?.memoryTokens).toBe(0);
  });

  it("excludes save_memory from activeToolNames when project disables memory or autoSaveMemory", () => {
    storeState.memories = [
      { id: "g1", content: "Global pref", projectId: null },
      { id: "p1", content: "Alpha fact", projectId: "proj-no-autosave" },
    ];
    storeState.projects = [
      {
        id: "proj-no-autosave",
        memoryEnabled: true,
        autoSaveMemory: false,
      },
    ];

    render(
      <ChatInputToolbar
        {...makeBaseProps({
          projectId: "proj-no-autosave",
          selectedTools: new Set([INTERNAL_TOOL_IDS.MANAGE_MEMORY]),
        })}
      />,
    );

    expect(capturedPillProps.latest?.toolNames).not.toContain(
      INTERNAL_TOOL_IDS.MANAGE_MEMORY,
    );
    expect(capturedPillProps.latest?.memoryTokens).toBe(
      estimateTokens(
        `${formatUserMemoriesSection(["Global pref"], false, true)}\n\n---\n\n${formatProjectMemoriesSection(["Alpha fact"], false)}`,
      ),
    );
  });
});
