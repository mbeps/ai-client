import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMentionCommands } from "@/hooks/chat/use-mention-commands";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

// ─── Safety-net mocks: prevent env/db/auth from loading ───────────────────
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

// ─── Mock store dependencies (server actions) ─────────────────────────────
vi.mock("@/actions/chats/create-chat", () => ({ createChat: vi.fn() }));
vi.mock("@/actions/chats/delete-chat", () => ({ deleteChat: vi.fn() }));
vi.mock("@/actions/chats/rename-chat", () => ({ renameChat: vi.fn() }));
vi.mock("@/actions/chats/move-chat", () => ({ moveChat: vi.fn() }));
vi.mock("@/actions/chats/delete-message", () => ({
  deleteMessage: vi.fn(),
}));
vi.mock("@/actions/chats/update-current-leaf", () => ({
  updateCurrentLeaf: vi.fn(),
}));
vi.mock("@/actions/chats/update-message-metadata", () => ({
  updateMessageMetadata: vi.fn(),
}));
vi.mock("@/actions/projects/list-projects", () => ({
  listProjects: vi.fn(),
}));
vi.mock("@/actions/agents/list-agents", () => ({
  listAgents: vi.fn(),
}));
vi.mock("@/actions/prompts/list-prompts", () => ({ listPrompts: vi.fn() }));
vi.mock("@/actions/mcp-servers/list-mcp-servers", () => ({
  listMcpServers: vi.fn(),
}));

// ─── Helpers ───────────────────────────────────────────────────────────────
const RESET_STATE = {
  chats: {} as Record<string, Chat>,
  projects: [],
  agents: [],
  prompts: [],
  knowledgebases: [],
  mcpServers: [],
};

const SAMPLE_PROMPTS = [
  {
    id: "p1",
    title: "Summarise",
    shortcut: "sum",
    content: "Summarise the following:",
    updatedAt: new Date(),
  },
  {
    id: "p2",
    title: "Translate",
    shortcut: "trans",
    content: "Translate to English:",
    updatedAt: new Date(),
  },
];

const SAMPLE_ASSISTANTS = [
  {
    id: "a1",
    name: "Code Reviewer",
    description: "Reviews code",
    prompt: "You are a code reviewer",
    tools: [],
    knowledgebases: [],
    updatedAt: new Date(),
  },
  {
    id: "a2",
    name: "Translator",
    description: "Translates text",
    prompt: "You are a translator",
    tools: [],
    knowledgebases: [],
    updatedAt: new Date(),
  },
];

const SAMPLE_KNOWLEDGEBASES = [
  {
    id: "kb1",
    userId: "u1",
    name: "Project Docs",
    description: "Project documentation",
    documentCount: 10,
    indexStatus: "ready" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "kb2",
    userId: "u1",
    name: "API Reference",
    description: "API reference docs",
    documentCount: 5,
    indexStatus: "stale" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

function makeInputEvent(value: string, selectionStart: number) {
  return {
    target: { value, selectionStart },
  } as React.ChangeEvent<HTMLTextAreaElement>;
}

function makeKeyEvent(key: string) {
  return { key, preventDefault: vi.fn() } as unknown as React.KeyboardEvent;
}

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("useMentionCommands", () => {
  const textareaRef = createRef<HTMLTextAreaElement>();

  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    useAppStore.setState({
      prompts: SAMPLE_PROMPTS,
      agents: SAMPLE_ASSISTANTS,
      skills: [],
      mcpPrompts: [],
    });
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("starts with openTrigger=null", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );
      expect(result.current.openTrigger).toBeNull();
    });

    it("starts with no selected prompt or assistant", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );
      expect(result.current.selectedPrompts).toEqual([]);
      expect(result.current.selectedAssistant).toBeNull();
    });

    it("starts with an empty filteredItems list", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );
      expect(result.current.filteredItems).toHaveLength(0);
    });

    it("initializes selectedPrompt from local prompt id", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, "p1"),
      );
      expect(result.current.selectedPrompts).toEqual([
        expect.objectContaining({ id: "p1", isMcp: false }),
      ]);
    });

    it("initializes selectedPrompt from mcp prompt id", () => {
      useAppStore.setState({
        mcpPrompts: [
          {
            serverId: "srv-1",
            serverName: "Server 1",
            name: "mcp-test",
            description: "Test mcp prompt",
          },
        ] as any,
      });

      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, "mcp:srv-1:mcp-test"),
      );
      expect(result.current.selectedPrompts).toEqual([
        expect.objectContaining({ id: "mcp:srv-1:mcp-test", isMcp: true }),
      ]);
    });

    it("returns null for unknown initialSelectedPromptId", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, "non-existent-prompt"),
      );
      expect(result.current.selectedPrompts).toEqual([]);
    });

    it("initializes selectedAssistant from assistant id", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, undefined, "a1"),
      );
      expect(result.current.selectedAssistant).toEqual(SAMPLE_ASSISTANTS[0]);
    });

    it("returns null for unknown initialSelectedAssistantId", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, undefined, "unknown-asst"),
      );
      expect(result.current.selectedAssistant).toBeNull();
    });

    it("hydrates selectedAssistant when agents load asynchronously after mount", () => {
      useAppStore.setState({ agents: [] });
      const setInput = vi.fn();
      const { result, rerender } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, undefined, "a1"),
      );
      expect(result.current.selectedAssistant).toBeNull();

      act(() => {
        useAppStore.setState({ agents: SAMPLE_ASSISTANTS });
      });
      rerender();

      expect(result.current.selectedAssistant).toEqual(SAMPLE_ASSISTANTS[0]);
    });
  });

  describe("slash command detection (/)", () => {
    it("opens command palette when input starts with /", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.openTrigger).toBe("/");
    });

    it("shows all accessible items when query is empty (/)", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.filteredItems).toHaveLength(
        SAMPLE_PROMPTS.length + SAMPLE_ASSISTANTS.length,
      );
    });

    it("filters prompts by shortcut match", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/sum", 4));
      });

      expect(result.current.filteredItems).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).shortcut).toBe("sum");
    });
  });

  describe("removed legacy triggers (@, #, \\)", () => {
    it.each(["@", "#", "\\"])("does not open command palette for %s", (char) => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent(char, 1));
      });

      expect(result.current.openTrigger).toBeNull();
      expect(result.current.filteredItems).toHaveLength(0);
    });
  });

  describe("assistant & knowledgebase filtering via /", () => {
    it("opens / even when activeChatAssistantId is set, but omits assistants", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, "some-id"),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.openTrigger).toBe("/");
      expect(result.current.filteredItems.map((i) => i.id)).toEqual(["p1", "p2"]);
    });

    it("filters assistants by name match via /", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/code", 5));
      });

      expect(result.current.filteredItems).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).name).toBe(
        "Code Reviewer",
      );
    });

    it("filters knowledgebases by name match via /", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, undefined, undefined, true, undefined, undefined, undefined, SAMPLE_KNOWLEDGEBASES),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/proj", 5));
      });

      expect(result.current.filteredItems).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).name).toBe(
        "Project Docs",
      );
    });

    it("filters knowledgebases by description match via /", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, undefined, undefined, true, undefined, undefined, undefined, SAMPLE_KNOWLEDGEBASES),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/api", 4));
      });

      expect(result.current.filteredItems).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).name).toBe(
        "API Reference",
      );
    });
  });

  describe("handleSelect", () => {
    it("removes the / trigger and sets selectedPrompt", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/sum", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/sum", 4));
      });

      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0]);
      });

      expect(setInput).toHaveBeenLastCalledWith("/sum ");
      expect(result.current.selectedPrompts).toEqual([SAMPLE_PROMPTS[0]]);
      expect(result.current.openTrigger).toBeNull();
    });

    it("removes the / trigger and sets selectedAssistant", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/code", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/code", 5));
      });

      act(() => {
        result.current.handleSelect(SAMPLE_ASSISTANTS[0]);
      });

      expect(setInput).toHaveBeenLastCalledWith("/Code Reviewer ");
      expect(result.current.selectedAssistant).toEqual(SAMPLE_ASSISTANTS[0]);
      expect(result.current.openTrigger).toBeNull();
    });

    it("removes the / trigger and sets selectedKnowledgebase", () => {
      const setInput = vi.fn();
      const onSelectKnowledgebase = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/proj",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          onSelectKnowledgebase,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/proj", 5));
      });

      act(() => {
        result.current.handleSelect(SAMPLE_KNOWLEDGEBASES[0]);
      });

      expect(setInput).toHaveBeenLastCalledWith("/Project Docs ");
      expect(onSelectKnowledgebase).toHaveBeenCalledWith(SAMPLE_KNOWLEDGEBASES[0]);
      expect(result.current.openTrigger).toBeNull();
    });

    it("selects a skill item and calls onSelectSkill", () => {
      const setInput = vi.fn();
      const onSelectSkill = vi.fn();
      const sampleSkill: any = {
        id: "sk-1",
        name: "code-review",
        displayName: "Code Review",
        description: "Review code",
        isEnabled: true,
        isSkill: true,
      };

      const { result } = renderHook(() =>
        useMentionCommands(
          "/code",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          onSelectSkill,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/code", 5));
      });

      act(() => {
        result.current.handleSelect(sampleSkill);
      });

      expect(onSelectSkill).toHaveBeenCalledWith(sampleSkill);
      expect(result.current.openTrigger).toBeNull();
    });

    it("focuses textarea after selection if ref is attached", () => {
      vi.useFakeTimers();
      const fakeTextarea = {
        focus: vi.fn(),
        setSelectionRange: vi.fn(),
      } as unknown as HTMLTextAreaElement;
      const ref = { current: fakeTextarea };

      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/sum", setInput, ref),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/sum", 4));
      });

      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0]);
        vi.runAllTimers();
      });

      expect(fakeTextarea.focus).toHaveBeenCalled();
      expect(fakeTextarea.setSelectionRange).toHaveBeenCalledWith(5, 5);
      vi.useRealTimers();
    });

    it("does nothing if openTrigger is null", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0]);
      });

      expect(setInput).not.toHaveBeenCalled();
    });
  });

  describe("handleKeyDown", () => {
    it("returns false if openTrigger is null", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      let handled = false;
      act(() => {
        handled = result.current.handleKeyDown(makeKeyEvent("ArrowDown"));
      });
      expect(handled).toBe(false);
    });

    it("navigates down and wraps around with ArrowDown", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      const initialIndex = result.current.selectedIndex;
      act(() => {
        const handled = result.current.handleKeyDown(makeKeyEvent("ArrowDown"));
        expect(handled).toBe(true);
      });
      expect(result.current.selectedIndex).toBe(initialIndex + 1);
    });

    it("navigates up and wraps around with ArrowUp", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      act(() => {
        const handled = result.current.handleKeyDown(makeKeyEvent("ArrowUp"));
        expect(handled).toBe(true);
      });
      expect(result.current.selectedIndex).toBe(result.current.filteredItems.length - 1);
    });

    it("selects current item with Enter", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/sum", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/sum", 4));
      });

      act(() => {
        const handled = result.current.handleKeyDown(makeKeyEvent("Enter"));
        expect(handled).toBe(true);
      });

      expect(result.current.selectedPrompts).toEqual([
        expect.objectContaining({ id: SAMPLE_PROMPTS[0].id }),
      ]);
    });

    it("closes the palette with Escape", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      expect(result.current.openTrigger).toBe("/");

      act(() => {
        result.current.handleKeyDown(makeKeyEvent("Escape"));
        const handled = result.current.handleKeyDown(makeKeyEvent("Escape"));
        expect(handled).toBe(true);
      });
      expect(result.current.openTrigger).toBeNull();
    });

    it("returns false for unhandled keys", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      let handled = true;
      act(() => {
        handled = result.current.handleKeyDown(makeKeyEvent("Tab"));
      });
      expect(handled).toBe(false);
    });
  });

  describe("skill filtering and line position detection", () => {
    it("filters enabled skills by name, displayName, or description", () => {
      const sampleSkills: any = [
        {
          id: "sk-1",
          name: "python-helper",
          displayName: "Python Helper",
          description: "Assists with python code",
          enabled: true,
        },
        {
          id: "sk-2",
          name: "disabled-skill",
          displayName: "Disabled Skill",
          description: "Should not appear",
          enabled: false,
        },
      ];

      useAppStore.setState({ skills: sampleSkills as any });
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/python", 7));
      });

      expect(result.current.filteredItems).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).name).toBe("python-helper");
    });

    it("does not open trigger when preceded by non-whitespace character", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("abc/test", 8));
      });

      expect(result.current.openTrigger).toBeNull();
    });

    it("closes trigger when newline exists after trigger", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/foo\nbar", 8));
      });

      expect(result.current.openTrigger).toBeNull();
    });

    it("closes trigger after space following a non-type-filter mention token", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/writing-code use", 17));
      });

      expect(result.current.openTrigger).toBeNull();
    });

    it("returns empty array for unknown openTrigger", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.setOpenTrigger("?" as any);
      });

      expect(result.current.filteredItems).toEqual([]);
    });
  });

  describe("MCP prompt filtering", () => {
    const SAMPLE_MCP_PROMPTS = [
      {
        serverId: "s1",
        serverName: "Server 1",
        name: "prompt1",
        description: "Prompt 1",
      },
      {
        serverId: "s2",
        serverName: "Server 2",
        name: "prompt2",
        description: "Prompt 2",
      },
    ];

    beforeEach(() => {
      useAppStore.setState({ mcpPrompts: SAMPLE_MCP_PROMPTS as any });
    });

    it("filters MCP prompts by selectedServerIds", () => {
      const setInput = vi.fn();
      const selectedServerIds = new Set(["s1"]);
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          selectedServerIds,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      // Should show local prompts + MCP prompts from s1
      const mcpItems = result.current.filteredItems.filter((i: any) => i.isMcp);
      expect(mcpItems).toHaveLength(1);
      expect(mcpItems[0].title).toBe("prompt1");
    });

    it("shows no MCP prompts if selectedServerIds is provided but empty", () => {
      const setInput = vi.fn();
      const selectedServerIds = new Set<string>();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          selectedServerIds,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      const mcpItems = result.current.filteredItems.filter((i: any) => i.isMcp);
      expect(mcpItems).toHaveLength(0);
    });

    it("shows all MCP prompts if selectedServerIds is not provided (backward compatibility)", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      const mcpItems = result.current.filteredItems.filter((i: any) => i.isMcp);
      expect(mcpItems).toHaveLength(SAMPLE_MCP_PROMPTS.length);
    });
  });

  // ── Additional branch coverage ──────────────────────────────────────────

  describe("additional branch coverage", () => {
    it("matches a skill on displayName alone and on description alone", () => {
      useAppStore.setState({
        skills: [
          {
            id: "sk-display",
            name: "alpha-helper",
            displayName: "Gamma Helper",
            description: "nothing relevant",
            enabled: true,
          },
          {
            id: "sk-desc",
            name: "bravo-helper",
            displayName: "Zeta Helper",
            description: "does omega things",
            enabled: true,
          },
          {
            id: "sk-nodesc",
            name: "charlie-helper",
            displayName: "Yankee Helper",
            description: undefined,
            enabled: true,
          },
          {
            id: "sk-off",
            name: "gamma-helper",
            displayName: "Gamma Helper",
            description: "nothing relevant",
            enabled: false,
          },
        ] as any,
      });
      const setInput = vi.fn();
      const { result, rerender } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/gamma", 6));
      });
      // Name does not match; displayName does. The disabled twin is excluded.
      expect(result.current.filteredItems.map((i: any) => i.id)).toEqual([
        "sk-display",
      ]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/omega", 7));
      });
      // Neither name nor displayName match; only description does.
      expect(result.current.filteredItems.map((i: any) => i.id)).toEqual([
        "sk-desc",
      ]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/yankee", 7));
      });
      // description is undefined — the optional call must not throw.
      expect(result.current.filteredItems.map((i: any) => i.id)).toEqual([
        "sk-nodesc",
      ]);

      rerender();
    });

    it("matches an MCP prompt on serverName alone and on description alone", () => {
      useAppStore.setState({
        mcpPrompts: [
          {
            serverId: "s1",
            serverName: "Omega Server",
            name: "alpha",
            description: "nothing",
          },
          {
            serverId: "s2",
            serverName: "Zeta Server",
            name: "bravo",
            description: "gamma description",
          },
        ] as any,
      });
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/omega", 6));
      });
      expect(
        result.current.filteredItems.filter((i: any) => i.isMcp),
      ).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).sourceServer).toBe(
        "Omega Server",
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/gamma", 6));
      });
      expect(
        result.current.filteredItems.filter((i: any) => i.isMcp),
      ).toHaveLength(1);
      expect((result.current.filteredItems[0] as any).sourceServer).toBe(
        "Zeta Server",
      );
    });

    it("treats a missing selectionStart as cursor position 0", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange({
          target: { value: "some text", selectionStart: null },
        } as unknown as React.ChangeEvent<HTMLTextAreaElement>);
      });

      // Cursor lands at 0, so no trigger is ever "before the cursor".
      expect(result.current.openTrigger).toBeNull();
      expect(setInput).toHaveBeenCalledWith("some text");
    });

    it("does not edit the input when the trigger is absent from the text before the cursor", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("no trigger here", setInput, textareaRef),
      );

      act(() => {
        result.current.setOpenTrigger("/");
      });
      expect(result.current.openTrigger).toBe("/");

      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0]);
      });

      expect(setInput).not.toHaveBeenCalled();
      expect(result.current.openTrigger).toBe("/");
      expect(result.current.selectedPrompts).toEqual([]);
    });

    it("does nothing on ArrowDown/ArrowUp when filtered list is empty", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/zzz", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/zzz", 4));
      });
      expect(result.current.filteredItems).toHaveLength(0);

      act(() => {
        expect(result.current.handleKeyDown(makeKeyEvent("ArrowDown"))).toBe(true);
        expect(result.current.handleKeyDown(makeKeyEvent("ArrowUp"))).toBe(true);
      });
      expect(result.current.selectedIndex).toBe(0);
    });

    it("closes the palette without selecting when an item matches no type guard", () => {
      const setInput = vi.fn();
      const onSelectSkill = vi.fn();
      const onSelectKnowledgebase = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          onSelectSkill,
          onSelectKnowledgebase,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({ id: "unknown", documentCount: 0 } as any);
      });

      expect(setInput).toHaveBeenLastCalledWith("");
      expect(onSelectSkill).not.toHaveBeenCalled();
      expect(onSelectKnowledgebase).not.toHaveBeenCalled();
      expect(result.current.selectedPrompts).toEqual([]);
      expect(result.current.selectedAssistant).toBeNull();
      expect(result.current.openTrigger).toBeNull();
    });

    it("consumes Enter without selecting when the filtered list is empty", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/zzz", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/zzz", 4));
      });
      expect(result.current.filteredItems).toHaveLength(0);
      setInput.mockClear();

      let handled = false;
      act(() => {
        handled = result.current.handleKeyDown(makeKeyEvent("Enter"));
      });

      expect(handled).toBe(true);
      expect(setInput).not.toHaveBeenCalled();
      expect(result.current.selectedPrompts).toEqual([]);
      expect(result.current.openTrigger).toBe("/");
    });
  });

  describe("multiple initial prompt ids", () => {
    it("hydrates one entry per id when initialSelectedPromptId is an array", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, ["p1", "p2"]),
      );

      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual([
        "p1",
        "p2",
      ]);
      for (const prompt of result.current.selectedPrompts) {
        expect(prompt).toEqual(
          expect.objectContaining({ isMcp: false, isSkill: false }),
        );
      }
    });

    it("skips ids that resolve to neither a local nor an MCP prompt", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          ["p1", "missing", "mcp:unknown-server:unknown-prompt"],
        ),
      );

      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual(["p1"]);
    });
  });

  describe("setSelectedPrompts", () => {
    it("clears the whole selection when passed []", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, ["p1", "p2"]),
      );
      expect(result.current.selectedPrompts).toHaveLength(2);

      act(() => {
        result.current.setSelectedPrompts([]);
      });

      expect(result.current.selectedPrompts).toEqual([]);
    });

    it("replaces the selection with the array passed", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef, null, ["p1", "p2"]),
      );
      expect(result.current.selectedPrompts).toHaveLength(2);

      const single: any = {
        ...SAMPLE_PROMPTS[1],
        isMcp: false,
        isSkill: false,
      };

      act(() => {
        result.current.setSelectedPrompts([single]);
      });

      expect(result.current.selectedPrompts).toEqual([single]);
    });

    it("accepts an MCP prompt item and keeps its id intact", () => {
      useAppStore.setState({
        mcpPrompts: [
          {
            serverId: "srv-1",
            serverName: "Server 1",
            name: "mcp-test",
            description: "Test mcp prompt",
          },
        ] as any,
      });
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.setSelectedPrompts([
          {
            id: "mcp:srv-1:mcp-test",
            title: "mcp-test",
            shortcut: "mcp-test",
            sourceServer: "Server 1",
            isMcp: true,
          } as any,
        ]);
      });

      expect(result.current.selectedPrompts).toEqual([
        expect.objectContaining({ id: "mcp:srv-1:mcp-test", isMcp: true }),
      ]);
    });
  });

  describe("multi-prompt selection guard", () => {
    it("appends a new prompt to an existing selection", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/trans",
          setInput,
          textareaRef,
          null,
          "p1",
        ),
      );
      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual(["p1"]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/trans", 6));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[1] as any);
      });

      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual([
        "p1",
        "p2",
      ]);
      expect(result.current.openTrigger).toBeNull();
    });

    it("keeps the selection unchanged when the prompt is already selected", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/sum",
          setInput,
          textareaRef,
          null,
          "p1",
        ),
      );
      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual(["p1"]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/sum", 4));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0] as any);
      });

      // Still one entry, not a duplicate.
      expect(result.current.selectedPrompts).toHaveLength(1);
      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual(["p1"]);
      expect(setInput).toHaveBeenLastCalledWith("/sum ");
      expect(result.current.openTrigger).toBeNull();
    });
  });

  describe("unknown open trigger", () => {
    it("still strips the trigger and closes the palette for a trigger outside '/', '@' and '#'", () => {
      const setInput = vi.fn();
      const onSelectSkill = vi.fn();
      const onSelectKnowledgebase = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "!bang",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          onSelectSkill,
          onSelectKnowledgebase,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      // The hook types openTrigger as "/" | "@" | "#" | null, so an unknown
      // trigger can only reach it through the setter the hook exposes.
      act(() => {
        result.current.handleInputChange(makeInputEvent("!bang", 5));
      });
      act(() => {
        result.current.setOpenTrigger("!" as never);
      });
      expect(result.current.openTrigger).toBe("!");

      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0] as any);
      });

      expect(setInput).toHaveBeenLastCalledWith("/sum ");
      expect(onSelectSkill).not.toHaveBeenCalled();
      expect(onSelectKnowledgebase).not.toHaveBeenCalled();
      expect(result.current.selectedPrompts).toEqual([]);
      expect(result.current.openTrigger).toBeNull();
    });
  });

  describe("promptScopeContext isolation", () => {
    const SCOPED_PROMPTS = [
      {
        id: "global-1",
        title: "Global Prompt",
        shortcut: "global",
        content: "Global content",
        projectIds: [],
        agentIds: [],
        updatedAt: new Date(),
      },
      {
        id: "proj-prompt-1",
        title: "Project Prompt",
        shortcut: "proj",
        content: "Project content",
        projectIds: ["proj-1"],
        agentIds: [],
        updatedAt: new Date(),
      },
      {
        id: "asst-prompt-1",
        title: "Assistant Prompt",
        shortcut: "asst",
        content: "Assistant content",
        projectIds: [],
        agentIds: ["asst-1"],
        updatedAt: new Date(),
      },
    ];

    beforeEach(() => {
      useAppStore.setState({ prompts: SCOPED_PROMPTS as any, agents: [] });
    });

    it("filters slash command suggestions using promptScopeContext in a project chat", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          { projectId: "proj-1", promptMode: "all" },
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      // Should show global-1 and proj-prompt-1, but not asst-prompt-1
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "global-1",
        "proj-prompt-1",
      ]);
    });

    it("filters out global prompts when promptMode is none", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          { projectId: "proj-1", promptMode: "none" },
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      // Should show only proj-prompt-1
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "proj-prompt-1",
      ]);
    });
  });

  describe("skillScopeContext isolation", () => {
    const SCOPED_SKILLS = [
      {
        id: "global-sk-1",
        name: "global-skill",
        displayName: "Global Skill",
        description: "Global description",
        enabled: true,
        projectIds: [],
        agentIds: [],
      },
      {
        id: "proj-sk-1",
        name: "proj-skill-1",
        displayName: "Project Skill",
        description: "Project 1 description",
        enabled: true,
        projectIds: ["proj-1"],
        agentIds: [],
      },
      {
        id: "asst-sk-1",
        name: "asst-skill-1",
        displayName: "Assistant Skill",
        description: "Assistant 1 description",
        enabled: true,
        projectIds: [],
        agentIds: ["asst-1"],
      },
    ];

    beforeEach(() => {
      useAppStore.setState({ skills: SCOPED_SKILLS as any, prompts: [], agents: [] });
    });

    it("filters slash command skill suggestions using skillScopeContext in a project chat", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          { projectId: "proj-1", skillMode: "dynamic" },
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      // Should show global-sk-1 and proj-sk-1, but not asst-sk-1
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "global-sk-1",
        "proj-sk-1",
      ]);
    });

    it("returns no skills when skillMode is none", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          { projectId: "proj-1", skillMode: "none" },
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.filteredItems).toHaveLength(0);
    });
  });

  describe("unified slash command detection (/) and type filtering", () => {
    it("opens command palette and lists skills, prompts, assistants, and knowledgebases", () => {
      useAppStore.setState({
        skills: [
          {
            id: "sk-1",
            name: "python-helper",
            displayName: "Python Helper",
            description: "Assists with python code",
            enabled: true,
          },
        ] as any,
      });

      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.openTrigger).toBe("/");
      expect(result.current.typeFilter).toBeNull();
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "sk-1",
        "p1",
        "p2",
        "a1",
        "a2",
        "kb1",
        "kb2",
      ]);
    });

    it("filters across all item types by query when using /", () => {
      useAppStore.setState({
        skills: [
          {
            id: "sk-1",
            name: "translate-skill",
            displayName: "Translate Skill",
            description: "Skill for translation",
            enabled: true,
          },
        ] as any,
      });

      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/trans", 6));
      });

      expect(result.current.typeFilter).toBeNull();
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "sk-1",
        "p2",
        "a2",
      ]);
    });

    it("omits assistants from / results when activeChatAssistantId is set", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          setInput,
          textareaRef,
          "a1",
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });

      expect(result.current.openTrigger).toBe("/");
      expect(result.current.filteredItems.map((i) => i.id)).toEqual([
        "p1",
        "p2",
        "kb1",
        "kb2",
      ]);
    });

    it.each([
      ["/skill", "skill", ["sk-1", "sk-2"]],
      ["/skills", "skill", ["sk-1", "sk-2"]],
      ["/skill python", "skill", ["sk-1"]],
      ["/prompt", "prompt", ["p1", "p2"]],
      ["/prompts sum", "prompt", ["p1"]],
      ["/agent", "agent", ["a1", "a2"]],
      ["/assistant code", "agent", ["a1"]],
      ["/knowledgebase", "knowledgebase", ["kb1", "kb2"]],
      ["/kb api", "knowledgebase", ["kb2"]],
    ])(
      "filters by type prefix %s -> typeFilter=%s",
      (typed, expectedType, expectedIds) => {
        useAppStore.setState({
          skills: [
            {
              id: "sk-1",
              name: "python-helper",
              displayName: "Python Helper",
              description: "Assists with python",
              enabled: true,
            },
            {
              id: "sk-2",
              name: "react-helper",
              displayName: "React Helper",
              description: "Assists with react",
              enabled: true,
            },
          ] as any,
        });

        const setInput = vi.fn();
        const { result } = renderHook(() =>
          useMentionCommands(
            "",
            setInput,
            textareaRef,
            null,
            undefined,
            undefined,
            true,
            undefined,
            undefined,
            undefined,
            SAMPLE_KNOWLEDGEBASES,
          ),
        );

        act(() => {
          result.current.handleInputChange(makeInputEvent(typed, typed.length));
        });

        expect(result.current.openTrigger).toBe("/");
        expect(result.current.typeFilter).toBe(expectedType);
        expect(result.current.filteredItems.map((i) => i.id)).toEqual(
          expectedIds,
        );
      },
    );

    it("does not treat hyphenated queries like /skill-creator as a type filter", () => {
      useAppStore.setState({
        skills: [
          {
            id: "sk-1",
            name: "skill-creator",
            displayName: "Skill Creator",
            description: "Creates skills",
            enabled: true,
          },
          {
            id: "sk-2",
            name: "other-skill",
            displayName: "Other Skill",
            description: "Other",
            enabled: true,
          },
        ] as any,
      });

      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/skill-creator", 14));
      });

      expect(result.current.typeFilter).toBeNull();
      expect(result.current.filteredItems.map((i) => i.id)).toEqual(["sk-1"]);
    });

    it("selects prompt, skill, assistant, and knowledgebase items from / trigger", () => {
      const onSelectSkill = vi.fn();
      const onSelectKnowledgebase = vi.fn();
      const setInput = vi.fn();
      const sampleSkill: any = {
        id: "sk-1",
        name: "code-review",
        displayName: "Code Review",
        description: "Review code",
        isEnabled: true,
        isSkill: true,
      };

      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          onSelectSkill,
          onSelectKnowledgebase,
          SAMPLE_KNOWLEDGEBASES,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/skill", 6));
      });
      act(() => {
        result.current.handleSelect(sampleSkill);
      });
      expect(onSelectSkill).toHaveBeenCalledWith(sampleSkill);
      expect(result.current.openTrigger).toBeNull();

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_PROMPTS[0]);
      });
      expect(result.current.selectedPrompts).toEqual([SAMPLE_PROMPTS[0]]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_KNOWLEDGEBASES[0]);
      });
      expect(onSelectKnowledgebase).toHaveBeenCalledWith(
        SAMPLE_KNOWLEDGEBASES[0],
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_ASSISTANTS[0]);
      });
      expect(result.current.selectedAssistant).toEqual(SAMPLE_ASSISTANTS[0]);
    });

    it("filters actions by name, title, or description and invokes onSelectAction", () => {
      const onSelectAction = vi.fn();
      const sampleAction = {
        id: "action-compact",
        name: "compact",
        title: "Compact Thread",
        description: "Summarize older messages",
        isAction: true as const,
      };
      const { result } = renderHook(() =>
        useMentionCommands(
          "/summarize",
          vi.fn(),
          { current: null },
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          [sampleAction as any],
          onSelectAction,
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/summarize", 10));
      });
      expect(result.current.filteredItems).toContainEqual(sampleAction);

      act(() => {
        result.current.handleSelect(sampleAction as any);
      });
      expect(onSelectAction).toHaveBeenCalledWith(sampleAction);
    });

    it("persists manual removal of initialSelectedAssistantId across subsequent agents store updates", () => {
      useAppStore.setState({ agents: [] });

      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          vi.fn(),
          createRef<HTMLTextAreaElement>(),
          null,
          undefined,
          "a1",
        ),
      );

      expect(result.current.selectedAssistant).toBeNull();

      // Delayed store hydration populates matching agent
      act(() => {
        useAppStore.setState({ agents: SAMPLE_ASSISTANTS as any });
      });
      expect(result.current.selectedAssistant?.id).toBe("a1");

      // User removes the assistant chip
      act(() => {
        result.current.setSelectedAssistant(null);
      });
      expect(result.current.selectedAssistant).toBeNull();

      // Subsequent store updates to agents must NOT re-hydrate the removed assistant
      act(() => {
        useAppStore.setState({
          agents: [...SAMPLE_ASSISTANTS, { id: "a3", name: "Extra" }] as any,
        });
      });
      expect(result.current.selectedAssistant).toBeNull();
    });

    it("hydrates initialSelectedPromptId when prompts load asynchronously after mount", () => {
      useAppStore.setState({ prompts: [] });

      const { result } = renderHook(() =>
        useMentionCommands(
          "",
          vi.fn(),
          createRef<HTMLTextAreaElement>(),
          null,
          ["p1"],
        ),
      );

      expect(result.current.selectedPrompts).toEqual([]);

      act(() => {
        useAppStore.setState({ prompts: SAMPLE_PROMPTS as any });
      });

      expect(result.current.selectedPrompts.map((p) => p.id)).toEqual(["p1"]);
    });

    it("handles empty array initialSelectedPromptId without hydrating", () => {
      useAppStore.setState({ prompts: SAMPLE_PROMPTS as any });

      const { result } = renderHook(() =>
        useMentionCommands("", vi.fn(), createRef<HTMLTextAreaElement>(), null, []),
      );

      expect(result.current.selectedPrompts).toEqual([]);
    });

    it("does not treat Object.prototype keys like /toString or /constructor as type filters", () => {
      const { result } = renderHook(() =>
        useMentionCommands("", vi.fn(), textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/toString foo", 13));
      });
      expect(result.current.openTrigger).toBeNull();
      expect(result.current.typeFilter).toBeNull();

      act(() => {
        result.current.handleInputChange(
          makeInputEvent("/constructor bar", 16),
        );
      });
      expect(result.current.openTrigger).toBeNull();
      expect(result.current.typeFilter).toBeNull();
    });

    it("inserts formatted slash tokens for skills, MCP prompts, and title-fallback prompts and skips whitespace names", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands("/", setInput, textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "mcp:srv:greet",
          name: "greet",
          title: "greet",
          shortcut: "greet",
          sourceServer: "srv",
          isMcp: true,
          isSkill: false,
        } as any);
      });
      expect(setInput).toHaveBeenLastCalledWith("/greet ");

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "p-fallback",
          title: "Summarize",
          shortcut: "",
          isMcp: false,
          isSkill: false,
        } as any);
      });
      expect(setInput).toHaveBeenLastCalledWith("/Summarize ");

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "p-prefixed",
          title: "Prefixed",
          shortcut: "/prefixed",
          isMcp: false,
          isSkill: false,
        } as any);
      });
      expect(setInput).toHaveBeenLastCalledWith("/prefixed ");

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "sk-empty",
          name: "   ",
          displayName: "Empty",
          isSkill: true,
          isMcp: false,
        } as any);
      });
      expect(setInput).toHaveBeenLastCalledWith("");
    });

    it("inserts formatted slash tokens for attachments, assistants, KBs, and nothing for actions", () => {
      const setInput = vi.fn();
      const onSelectAction = vi.fn();
      const { result } = renderHook(() =>
        useMentionCommands(
          "/",
          setInput,
          textareaRef,
          null,
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          undefined,
          SAMPLE_KNOWLEDGEBASES,
          undefined,
          undefined,
          undefined,
          onSelectAction,
          [
            {
              id: "att-1",
              type: "document",
              name: "report.pdf",
              mimeType: "application/pdf",
              sizeBytes: 1024,
              dataUrl: "",
              isAttachment: true,
              isMcp: false,
              source: "current",
            },
          ],
        ),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "att-1",
          type: "document",
          name: "report.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
          dataUrl: "",
          isAttachment: true,
          isMcp: false,
          source: "current",
        });
      });
      expect(setInput).toHaveBeenLastCalledWith("/report.pdf ");

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "a1",
          name: "Code Reviewer",
          isMcp: false,
          isSkill: false,
        } as any);
      });
      expect(setInput).toHaveBeenLastCalledWith("/Code Reviewer ");

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect(SAMPLE_KNOWLEDGEBASES[0] as any);
      });
      expect(setInput).toHaveBeenLastCalledWith(
        `/${SAMPLE_KNOWLEDGEBASES[0].name} `,
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/", 1));
      });
      act(() => {
        result.current.handleSelect({
          id: "action:compact",
          name: "compact",
          title: "Compact",
          description: "Compact context",
          isAction: true,
          isMcp: false,
        });
      });
      expect(setInput).toHaveBeenLastCalledWith("");
      expect(onSelectAction).toHaveBeenCalledTimes(1);
    });

    it("orders owned skills and prompts before shared ones on slug collision", () => {
      useAppStore.setState({
        agents: [],
        skills: [
          {
            id: "sk-shared",
            name: "review",
            displayName: "Shared Review",
            description: "from alex",
            enabled: true,
            access: { role: "user", ownerId: "u2", ownerName: "Alex" },
          },
          {
            id: "sk-own",
            name: "review",
            displayName: "My Review",
            description: "mine",
            enabled: true,
            access: { role: "owner", ownerId: "u1", ownerName: "Me" },
          },
        ] as any,
        prompts: [
          {
            id: "pr-shared",
            title: "Shared Brief",
            shortcut: "brief",
            content: "shared",
            access: { role: "viewer", ownerId: "u2", ownerName: "Alex" },
          },
          {
            id: "pr-own",
            title: "My Brief",
            shortcut: "brief",
            content: "own",
          },
        ] as any,
      });

      const { result } = renderHook(() =>
        useMentionCommands("", vi.fn(), textareaRef),
      );

      act(() => {
        result.current.handleInputChange(makeInputEvent("/review", 7));
      });
      expect(result.current.filteredItems.map((i: any) => i.id)).toEqual([
        "sk-own",
        "sk-shared",
      ]);

      act(() => {
        result.current.handleInputChange(makeInputEvent("/brief", 6));
      });
      expect(result.current.filteredItems.map((i: any) => i.id)).toEqual([
        "pr-own",
        "pr-shared",
      ]);
    });
  });
});


