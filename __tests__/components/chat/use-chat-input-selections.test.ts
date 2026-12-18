import { act, renderHook } from "@testing-library/react";
import { createRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { useChatInputSelections, type ChatInputSelectionsOptions } from "@/components/chat/input/use-chat-input-selections";
import { useChatInteraction, type ChatInteractionProps, type UseChatInteractionOptions } from "@/components/chat/input/use-chat-interaction";
import { LINKABLE_BUILT_IN_AGENT_IDS } from "@/config/built-in-agents";
import { useAppStore } from "@/lib/store/use-app-store";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";
import type { Message } from "@/types/message/message";
import type { Skill } from "@/types/skill/skill";

vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));
vi.mock("@/drizzle/db", () => ({ db: {} }));
vi.mock("@/lib/auth/auth", () => ({ auth: {} }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

describe("useChatInputSelections - knowledgebase sync & mentions", () => {
  const baseProps = {
    initialSelectedServerIds: [],
    initialSelectedTools: [],
    initialSelectedKbs: [] as string[],
    initialSelectedSkillIds: [],
    initialSubagentsEnabled: false,
  };

  it("syncs selectedKbs when initialSelectedKbs hydrates after mount", () => {
    const { result, rerender } = renderHook(
      (props) => useChatInputSelections(props),
      { initialProps: baseProps },
    );

    expect(Array.from(result.current.selectedKbs)).toEqual([]);

    rerender({
      ...baseProps,
      initialSelectedKbs: ["kb-agent-1", "kb-agent-2"],
    });

    expect(Array.from(result.current.selectedKbs)).toEqual([
      "kb-agent-1",
      "kb-agent-2",
    ]);
  });

  it("calls onKnowledgebaseChange when adding a KB via onMentionKb", () => {
    const onKnowledgebaseChange = vi.fn();
    const { result } = renderHook(() =>
      useChatInputSelections({
        ...baseProps,
        initialSelectedKbs: ["kb-agent-1"],
        onKnowledgebaseChange,
      }),
    );

    act(() => {
      result.current.onMentionKb({ id: "kb-mentioned-1" });
    });

    expect(Array.from(result.current.selectedKbs)).toEqual([
      "kb-agent-1",
      "kb-mentioned-1",
    ]);
    expect(onKnowledgebaseChange).toHaveBeenCalledWith([
      "kb-agent-1",
      "kb-mentioned-1",
    ]);
  });

  it("auto-enables subagents when mentioning an assistant with subagentIds in useChatInteraction", () => {
    const orchestratorAgent = {
      id: "asst-orch-1",
      name: "Orchestrator",
      description: "Delegates tasks",
      prompt: "Prompt",
      tools: [],
      subagentIds: ["sub-1"],
      updatedAt: new Date(),
    } as any;

    useAppStore.setState({
      agents: [orchestratorAgent],
      prompts: [],
      skills: [],
      mcpPrompts: [],
    });

    const textareaRef = createRef<HTMLTextAreaElement>();
    const setInput = vi.fn();

    const { result } = renderHook(() =>
      useChatInteraction({
        props: {
          onSend: vi.fn(),
          initialSubagentsEnabled: false,
        },
        services: {
          supportsVision: true,
          supportsTools: true,
          hasNoModels: false,
          modelId: "gpt-4o",
          skills: [],
          knowledgebases: [],
          handleApiError: vi.fn(),
        } as any,
        input: "@orch",
        setInput,
        textareaRef,
        canMentionAssistant: true,
      }),
    );

    expect(result.current.selections.subagentsEnabled).toBe(false);

    act(() => {
      result.current.mentions.setSelectedAssistant(orchestratorAgent);
    });

    expect(result.current.selections.subagentsEnabled).toBe(true);
    expect(result.current.selections.selectedSubagentIds).toEqual(["sub-1"]);
  });

  it("defaults selectedSubagentIds to LINKABLE_BUILT_IN_AGENT_IDS and syncs on hydration", () => {
    const { result, rerender } = renderHook(
      (props: typeof baseProps & { initialSubagentIds?: string[] }) =>
        useChatInputSelections(props),
      { initialProps: baseProps },
    );

    expect(result.current.selectedSubagentIds).toEqual([
      ...LINKABLE_BUILT_IN_AGENT_IDS,
    ]);

    rerender({
      ...baseProps,
      initialSubagentIds: ["builtin:planner", "custom-1"],
    });

    expect(result.current.selectedSubagentIds).toEqual([
      "builtin:planner",
      "custom-1",
    ]);
  });

  it("toggles and bulk-selects subagent IDs via handleToggleSubagentId and handleSelectSubagentIds", () => {
    const { result } = renderHook(() =>
      useChatInputSelections({
        ...baseProps,
        initialSubagentIds: ["builtin:researcher"],
      }),
    );

    expect(result.current.selectedSubagentIds).toEqual(["builtin:researcher"]);

    act(() => {
      result.current.handleToggleSubagentId("custom-1");
    });
    expect(result.current.selectedSubagentIds).toEqual([
      "builtin:researcher",
      "custom-1",
    ]);

    act(() => {
      result.current.handleToggleSubagentId("builtin:researcher");
    });
    expect(result.current.selectedSubagentIds).toEqual(["custom-1"]);

    act(() => {
      result.current.handleSelectSubagentIds([
        "builtin:planner",
        "builtin:worker",
      ]);
    });
    expect(result.current.selectedSubagentIds).toEqual([
      "builtin:planner",
      "builtin:worker",
    ]);

    act(() => {
      result.current.handleSelectSubagentIds([]);
    });
    expect(result.current.selectedSubagentIds).toEqual([]);
  });

  it("preserves restored delegation settings when editing a message with initialSelectedAssistantId", () => {
    const agentA = {
      id: "asst-a",
      name: "Agent A",
      description: "First",
      prompt: "Prompt A",
      tools: [],
      subagentIds: ["sub-b", "sub-c"],
      updatedAt: new Date(),
    } as any;
    const agentD = {
      id: "asst-d",
      name: "Agent D",
      description: "Second",
      prompt: "Prompt D",
      tools: [],
      subagentIds: ["sub-e"],
      updatedAt: new Date(),
    } as any;

    useAppStore.setState({
      agents: [agentA, agentD],
      prompts: [],
      skills: [],
      mcpPrompts: [],
    });

    const textareaRef = createRef<HTMLTextAreaElement>();
    const { result } = renderHook(() =>
      useChatInteraction({
        props: {
          onSend: vi.fn(),
          initialSelectedAssistantId: "asst-a",
          initialSubagentsEnabled: false,
          initialSubagentIds: ["sub-b"],
        },
        services: {
          supportsVision: true,
          supportsTools: true,
          hasNoModels: false,
          modelId: "gpt-4o",
          skills: [],
          knowledgebases: [],
          handleApiError: vi.fn(),
        } as any,
        input: "edited message",
        setInput: vi.fn(),
        textareaRef,
        canMentionAssistant: true,
      }),
    );

    expect(result.current.selections.subagentsEnabled).toBe(false);
    expect(result.current.selections.selectedSubagentIds).toEqual(["sub-b"]);

    act(() => {
      result.current.mentions.setSelectedAssistant(agentD);
    });
    expect(result.current.selections.subagentsEnabled).toBe(true);
    expect(result.current.selections.selectedSubagentIds).toEqual(["sub-e"]);

    act(() => {
      result.current.mentions.setSelectedAssistant(undefined);
    });
    expect(result.current.selections.subagentsEnabled).toBe(true);
  });

  it("filters excludedInternalToolIds out of DEFAULT_ENABLED_TOOLS", () => {
    const { result } = renderHook(() =>
      useChatInputSelections({
        excludedInternalToolIds: [
          "internal:tool:manage_artifact",
          "internal:tool:interactive_ui",
        ],
      }),
    );

    expect(
      result.current.selectedTools.has("internal:tool:manage_artifact"),
    ).toBe(false);
    expect(
      result.current.selectedTools.has("internal:tool:interactive_ui"),
    ).toBe(false);
  });

  it("removes serverId from selectedServerIds when all its tools are deselected via toggleTool or handleBulkSelect", () => {
    const { result } = renderHook(() =>
      useChatInputSelections({
        initialSelectedServerIds: ["srv-1"],
        initialSelectedTools: ["srv-1:tool:read", "srv-1:tool:write"],
      }),
    );

    expect(result.current.selectedServerIds.has("srv-1")).toBe(true);

    act(() => {
      result.current.toggleTool("srv-1", "read");
    });
    expect(result.current.selectedServerIds.has("srv-1")).toBe(true);

    act(() => {
      result.current.toggleTool("srv-1", "write");
    });
    expect(result.current.selectedServerIds.has("srv-1")).toBe(false);

    act(() => {
      result.current.handleBulkSelect("srv-1", ["read", "write"], true);
    });
    expect(result.current.selectedServerIds.has("srv-1")).toBe(true);

    act(() => {
      result.current.handleBulkSelect("srv-1", ["read", "write"], false);
    });
    expect(result.current.selectedServerIds.has("srv-1")).toBe(false);
  });

  it("accepts new server, skill, tool and delegation defaults after hydration", () => {
    const { result, rerender } = renderHook(useChatInputSelections, {
      initialProps: {} as ChatInputSelectionsOptions,
    });
    rerender({
      initialSelectedServerIds: ["calendar"],
      initialSelectedTools: ["calendar:tool:read"],
      initialSelectedSkillIds: ["review"],
      initialSubagentsEnabled: true,
      initialSubagentModelId: "worker",
      initialSubagentIds: ["reviewer"],
      initialApprovalMode: "auto",
    });
    expect(result.current).toMatchObject({
      selectedServerIds: new Set(["calendar"]),
      selectedTools: new Set(["calendar:tool:read"]),
      selectedSkills: new Set(["review"]),
      subagentsEnabled: true,
      subagentModelId: "worker",
      selectedSubagentIds: ["reviewer"],
      approvalMode: "auto",
    });
    rerender({});
    expect(result.current.selectedSubagentIds).toEqual([...LINKABLE_BUILT_IN_AGENT_IDS]);
    expect(result.current.approvalMode).toBe("ask");
    act(() => result.current.toggleApprovalMode());
    expect(result.current.approvalMode).toBe("auto");
  });

  it("prioritizes persisted chat selections and writes single and batch changes back", () => {
    const chatId = "coverage-chat";
    const store = useChatToolsStore.getState();
    store.setChatTools(chatId, ["calendar:tool:read", "internal:tool:manage_memory"]);
    store.setChatApprovalMode(chatId, "auto");
    const initialProps: ChatInputSelectionsOptions = {
      chatId,
      initialSelectedServerIds: ["other"],
      initialSelectedTools: ["other:tool:search"],
      initialApprovalMode: "ask",
      excludedInternalToolIds: ["internal:tool:manage_memory"],
    };
    const { result, rerender, unmount } = renderHook(useChatInputSelections, { initialProps });
    try {
      expect(result.current.selectedTools).toEqual(new Set(["calendar:tool:read"]));
      expect(result.current.selectedServerIds).toEqual(new Set(["calendar"]));
      expect(result.current.approvalMode).toBe("auto");
      rerender({ ...initialProps, initialSelectedServerIds: ["late"], initialSelectedTools: ["late:tool:search"] });
      expect(result.current.selectedTools).toEqual(new Set(["calendar:tool:read"]));
      expect(result.current.selectedServerIds).toEqual(new Set(["calendar"]));
      act(() => {
        result.current.toggleTool("calendar", "read");
        result.current.handleBulkSelect("other", ["search"], true);
        result.current.toggleApprovalMode();
      });
      expect(useChatToolsStore.getState().toolsByChat[chatId]).toEqual(["other:tool:search"]);
      expect(useChatToolsStore.getState().approvalModeByChat[chatId]).toBe("ask");
    } finally {
      unmount();
      store.clearChatTools(chatId);
    }
  });

  it("toggles and clears skills and knowledge bases without adding duplicate mentions", () => {
    const onKnowledgebaseChange = vi.fn();
    const { result } = renderHook(() => useChatInputSelections({
      initialSelectedKbs: ["initial"],
      initialSelectedSkillIds: ["review"],
      onKnowledgebaseChange,
    }));
    act(() => {
      result.current.handleToggleKb("initial");
      result.current.handleToggleKb("added");
      result.current.onMentionKb({ id: "added" });
      result.current.handleRemoveKb("added");
      result.current.handleToggleSkill("review");
      result.current.onMentionSkill({ id: "proofread" });
      result.current.handleRemoveSkill("proofread");
      result.current.handleToggleSkill("summarize");
    });
    expect(onKnowledgebaseChange.mock.calls).toEqual([[[]], [["added"]], [[]]]);
    expect(result.current.selectedKbs.size).toBe(0);
    expect(result.current.selectedSkills).toEqual(new Set(["summarize"]));
    act(() => result.current.clearSelectedSkills());
    expect(result.current.selectedSkills.size).toBe(0);

    const noListener = renderHook(() => useChatInputSelections({}));
    act(() => {
      noListener.result.current.handleToggleKb("one");
      noListener.result.current.handleRemoveKb("one");
      noListener.result.current.addKbById("two");
    });
    expect(noListener.result.current.selectedKbs).toEqual(new Set(["two"]));
  });
});

describe("Chat interaction controls", () => {
  const messages: Message[] = ["u", "a"].map((id, index) => ({
    id, chatId: "chat", role: index === 0 ? "user" : "assistant", content: id,
    parentId: index === 0 ? null : "u", childrenIds: index === 0 ? ["a"] : [],
    createdAt: new Date(), metadata: null,
  }));

  function renderInteraction(
    overrides: Partial<ChatInteractionProps> = {},
    model: Partial<UseChatInteractionOptions["services"]> = {},
  ) {
    const services = {
      supportsVision: true, supportsTools: true, hasNoModels: false, isModelsLoading: false,
      modelId: "model", skills: [], knowledgebases: [], handleApiError: vi.fn(),
      ...model,
    } as UseChatInteractionOptions["services"];
    const textareaRef = createRef<HTMLTextAreaElement>();
    const props = { onSend: vi.fn(), ...overrides };
    return renderHook(() => {
      const [input, setInput] = useState("");
      return useChatInteraction({
        props, services, input, setInput, textareaRef, canMentionAssistant: true,
      });
    });
  }

  it.each([
    [false, 2, null],
    [true, 2, "Wait for the current response to finish before compacting"],
    [false, 0, "Need at least 2 messages to compact"],
  ] as const)("runs the compact command only on an idle thread with enough messages", (isLoading, count, expected) => {
    vi.mocked(toast.info).mockClear();
    const onCompact = vi.fn();
    const { result } = renderInteraction({ onCompact, thread: count ? messages.slice(0, count) : undefined, isLoading });
    const value = "/compact";
    act(() => result.current.mentions.handleInputChange({
      target: { value, selectionStart: value.length },
    } as ChangeEvent<HTMLTextAreaElement>));
    const action = result.current.mentions.filteredItems.find((item) => item.id === "action:compact");
    expect(action).toBeDefined();
    act(() => result.current.mentions.handleSelect(action!));
    expect(result.current.canCompact).toBe(expected === null);
    if (expected) {
      expect(toast.info).toHaveBeenCalledWith(expected);
      expect(onCompact).not.toHaveBeenCalled();
    } else {
      expect(onCompact).toHaveBeenCalledExactlyOnceWith("model");
    }
  });

  it("does not change delegation for an agent with no linked workers", () => {
    const { result } = renderInteraction({ initialSubagentsEnabled: false, initialSubagentIds: [] }, { hasNoModels: true });
    const agent = { id: "no-workers", name: "Reader", subagentIds: [] } as NonNullable<typeof result.current.mentions.selectedAssistant>;
    act(() => result.current.mentions.setSelectedAssistant(agent));
    expect(result.current.selections.subagentsEnabled).toBe(false);
    expect(result.current.selections.selectedSubagentIds).toEqual([]);
    expect(result.current.isSendDisabled).toBe(true);
  });

  it("reports the vision restriction through the shared API error handler", async () => {
    const handleApiError = vi.fn();
    const { result } = renderInteraction({}, { supportsVision: false, handleApiError });
    const image = new File(["image"], "picture.png", { type: "image/png" });
    await act(() => result.current.attachments.addFiles([image]));
    expect(result.current.attachments.attachments).toEqual([]);
    expect(handleApiError).toHaveBeenCalledWith(expect.objectContaining({ code: "ATTACHMENT_VISION_UNSUPPORTED" }));
  });

  it("tracks skill context and clears or opens composer overlays", () => {
    const first: Skill = {
      id: "review", name: "review", displayName: "Review", description: "Review drafts",
      content: "Read the draft carefully.", files: [{ path: "guide.md", content: "Check links." }],
      enabled: true, createdAt: new Date(), updatedAt: new Date(),
    };
    const second = { ...first, id: "proof", name: "proof", files: [] };
    const { result } = renderInteraction({ initialSelectedSkillIds: ["review"] }, { skills: [first, second] });
    expect(result.current.selectedSkillTokens).toBeGreaterThan(0);
    expect(result.current.availableSkillCount).toBe(1);
    act(() => result.current.handleOpenSubagents());
    expect(result.current.selections.isSubagentDialogOpen).toBe(true);
    act(() => result.current.mentions.setOpenTrigger("/"));
    act(() => result.current.handleCloseMentions());
    expect(result.current.mentions.openTrigger).toBeNull();
    act(() => result.current.handleRemoveAssistant());
    expect(result.current.mentions.selectedAssistant).toBeNull();

    const noSkills = renderInteraction({ skillMode: "none" }, { skills: [first], supportsTools: false });
    expect(noSkills.result.current.selectedSkillTokens).toBe(0);
    expect(noSkills.result.current.availableSkillCount).toBe(0);
    // Older skill records may omit the bundled files field.
    const legacy = { ...first, files: undefined } as unknown as Skill;
    const withoutTools = renderInteraction(
      { initialSelectedSkillIds: ["review"] },
      { skills: [legacy, second], supportsTools: false },
    );
    expect(withoutTools.result.current.selectedSkillTokens).toBeGreaterThan(0);
    expect(withoutTools.result.current.availableSkillCount).toBe(0);
  });
});
