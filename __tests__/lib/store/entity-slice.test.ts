import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearHydrationState } from "@/lib/store/hydrated-resources";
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

// ─── Mock all server actions ───────────────────────────────────────────────
// Projects
vi.mock("@/actions/projects/list-projects", () => ({
  listProjects: vi.fn(),
}));

// Agents
vi.mock("@/actions/agents/list-agents", () => ({
  listAgents: vi.fn(),
}));

// Prompts
vi.mock("@/actions/prompts/list-prompts", () => ({ listPrompts: vi.fn() }));

// MCP Servers
vi.mock("@/actions/mcp-servers/list-mcp-servers", () => ({
  listMcpServers: vi.fn(),
}));

// Public MCP Servers
vi.mock("@/actions/mcp-servers/list-public-mcp-servers", () => ({
  listPublicMcpServers: vi.fn(),
}));

// Skills
vi.mock("@/actions/skills/list-skills", () => ({
  listSkills: vi.fn(),
}));

// Workflows
vi.mock("@/actions/workflows/list-workflows", () => ({
  listWorkflows: vi.fn(),
}));

// User Settings
vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: vi.fn(),
}));

// Memories
vi.mock("@/actions/memories/list-memories", () => ({
  listMemories: vi.fn(),
}));

// Discover All Prompts
vi.mock("@/actions/mcp/discover-all-prompts", () => ({
  discoverAllPrompts: vi.fn(),
}));

import { listAgents as listAgentsAction } from "@/actions/agents/list-agents";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { listMcpServers as listMcpServersAction } from "@/actions/mcp-servers/list-mcp-servers";
import { listPublicMcpServers as listPublicMcpServersAction } from "@/actions/mcp-servers/list-public-mcp-servers";
import { listSkills as listSkillsAction } from "@/actions/skills/list-skills";
import { listWorkflows as listWorkflowsAction } from "@/actions/workflows/list-workflows";
import { getUserSettings as getUserSettingsAction } from "@/actions/user-settings/get-user-settings";
import { listMemories as listMemoriesAction } from "@/actions/memories/list-memories";
import { discoverAllPrompts as discoverAllPromptsAction } from "@/actions/mcp/discover-all-prompts";
// ─── Import mocked modules for per-test configuration ─────────────────────
import { listProjects as listProjectsAction } from "@/actions/projects/list-projects";
import { listPrompts as listPromptsAction } from "@/actions/prompts/list-prompts";

// ─── Chat slice mocks (needed because entity-slice modifies chats too) ─────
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

// ─── Helpers ───────────────────────────────────────────────────────────────
const RESET_STATE = {
  chats: {} as Record<string, Chat>,
  projects: [],
  agents: [],
  prompts: [],
  mcpServers: [],
};

const NOW = new Date().toISOString();

const makeProjectRow = (id: string, name = "Test Project") => ({
  id,
  name,
  description: null,
  globalPrompt: null,
  userId: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
});

const makeAgentRow = (
  id: string,
  name = "Test Agent",
  overrides: Record<string, unknown> = {},
) => ({
  id,
  name,
  description: null,
  prompt: null,
  subagentPrompt: null,
  modelId: null,
  knowledgebaseIds: [],
  tools: [],
  skillMode: "dynamic",
  skillIds: [],
  promptMode: "all",
  promptIds: [],
  subagentIds: [],
  guardrails: DEFAULT_AGENT_GUARDRAILS,
  usedByCount: 0,
  userId: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

const makePromptRow = (id: string, title = "Test Prompt") => ({
  id,
  title,
  shortcut: "test",
  content: "Prompt content",
  userId: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
});

const makeMcpRow = (id: string, name = "Test MCP") => ({
  id,
  name,
  url: "https://api.example.com/mcp",
  headers: null,
  enabled: true,
  isPublic: false,
  userId: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
});

// ─── Tests ─────────────────────────────────────────────────────────────────
describe("EntitySlice — initial state", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("starts with empty projects array", () => {
    expect(useAppStore.getState().projects).toEqual([]);
  });

  it("starts with empty agents array", () => {
    expect(useAppStore.getState().agents).toEqual([]);
  });

  it("starts with empty prompts array", () => {
    expect(useAppStore.getState().prompts).toEqual([]);
  });

  it("starts with empty mcpServers array", () => {
    expect(useAppStore.getState().mcpServers).toEqual([]);
  });
});

// ─── Projects ──────────────────────────────────────────────────────────────
describe("EntitySlice — Projects", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  describe("loadProjects", () => {
    it("replaces projects with rows from server action", async () => {
      vi.mocked(listProjectsAction).mockResolvedValueOnce([
        { ...makeProjectRow("p1", "Alpha"), access: { level: "edit" } } as any,
        makeProjectRow("p2", "Beta"),
      ]);
      await useAppStore.getState().loadProjects();
      const projects = useAppStore.getState().projects;
      expect(projects).toHaveLength(2);
      expect(projects[0].name).toBe("Alpha");
      expect((projects[0] as any).access).toEqual({ level: "edit" });
    });
  });
});

// ─── Agents ────────────────────────────────────────────────────────────────
describe("EntitySlice — Agents", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  describe("loadAgents", () => {
    it("merges custom agents from server action with BUILT_IN_AGENTS", async () => {
      vi.mocked(listAgentsAction).mockResolvedValueOnce([
        makeAgentRow("a1", "My Bot", {
          reasoningEffort: "high",
          subagentIds: ["builtin:researcher"],
          usedByCount: 0,
          access: { level: "edit" },
        } as any),
      ] as any);
      await useAppStore.getState().loadAgents();
      const agents = useAppStore.getState().agents;
      expect(agents).toHaveLength(1 + BUILT_IN_AGENTS.length);
      expect(agents[0].name).toBe("My Bot");
      expect(agents[0].reasoningEffort).toBe("high");
      expect(agents[0].isOrchestrator).toBe(true);
      expect(agents[0].isBuiltIn).toBe(false);
      expect((agents[0] as any).access).toEqual({ level: "edit" });
      expect(agents.some((a) => a.id === "builtin:researcher" && a.isBuiltIn)).toBe(
        true,
      );
    });

    it("handles Result failure in loadAgents without throwing", async () => {
      vi.mocked(listAgentsAction).mockResolvedValueOnce({
        ok: false,
        error: { code: "DB_ERROR", message: "DB down" },
      } as any);
      await useAppStore.getState().loadAgents();
      expect(useAppStore.getState().loadError).toBe("DB down");
    });

    it("handles Result success in loadAgents", async () => {
      vi.mocked(listAgentsAction).mockResolvedValueOnce({
        ok: true,
        value: [makeAgentRow("a2", "Result Bot")],
      } as any);
      await useAppStore.getState().loadAgents();
      expect(useAppStore.getState().loadError).toBeNull();
      expect(useAppStore.getState().agents[0].name).toBe("Result Bot");
    });
  });

  describe("deleteAgent", () => {
    it("removes agent and cascades unbind across chats, agents, and projects", () => {
      useAppStore.setState({
        agents: [
          {
            ...BUILT_IN_AGENTS[0],
            id: "leaf-1",
            name: "Leaf",
            isBuiltIn: false,
            subagentIds: [],
          },
          {
            ...BUILT_IN_AGENTS[0],
            id: "orch-1",
            name: "Orch",
            isBuiltIn: false,
            isOrchestrator: true,
            subagentIds: ["leaf-1", "builtin:researcher"],
          },
        ],
        projects: [
          {
            id: "proj-1",
            userId: "user-1",
            name: "Proj",
            description: "",
            globalPrompt: "",
            tools: [],
            skillMode: "dynamic",
            skillIds: [],
            promptMode: "all",
            promptIds: [],
            subagentIds: ["leaf-1"],
            knowledgebaseId: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        chats: {
          "chat-1": {
            id: "chat-1",
            title: "Agent Chat",
            agentId: "leaf-1",
            messages: {},
            currentLeafId: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
      });

      useAppStore.getState().deleteAgent("leaf-1");

      const state = useAppStore.getState();
      expect(state.agents.find((a) => a.id === "leaf-1")).toBeUndefined();
      const orch = state.agents.find((a) => a.id === "orch-1");
      expect(orch?.subagentIds).toEqual(["builtin:researcher"]);
      expect(orch?.isOrchestrator).toBe(true);
      expect(state.projects[0].subagentIds).toEqual([]);
      expect(state.chats["chat-1"].agentId).toBeUndefined();
    });

    it("strips deleted agentId from prompts and skills", () => {
      useAppStore.setState({
        agents: [
          {
            ...BUILT_IN_AGENTS[0],
            id: "leaf-1",
            name: "Leaf",
            isBuiltIn: false,
            subagentIds: [],
          },
        ],
        prompts: [
          {
            id: "p1",
            userId: "u1",
            title: "Prompt 1",
            shortcut: "p1",
            content: "hi",
            projectIds: ["proj-1"],
            agentIds: ["leaf-1", "other-agent"],
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        skills: [
          {
            id: "s1",
            userId: "u1",
            name: "skill-1",
            displayName: "Skill 1",
            description: "desc",
            content: "body",
            files: [],
            enabled: true,
            projectIds: [],
            agentIds: ["leaf-1"],
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      });

      useAppStore.getState().deleteAgent("leaf-1");

      const state = useAppStore.getState();
      expect(state.prompts[0].agentIds).toEqual(["other-agent"]);
      expect(state.skills[0].agentIds).toEqual([]);
    });

    it("addMemory deduplicates by id so repeated saves do not duplicate keys", () => {
      const m1 = {
        id: "mem-1",
        userId: "u1",
        content: "First",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const m1Updated = { ...m1, content: "Updated", updatedAt: new Date() };
      useAppStore.getState().addMemory(m1);
      useAppStore.getState().addMemory(m1Updated);

      const memories = useAppStore.getState().memories;
      expect(memories).toHaveLength(1);
      expect(memories[0].content).toBe("Updated");
    });
  });
});

// ─── Prompts ───────────────────────────────────────────────────────────────
describe("EntitySlice — Prompts", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  describe("loadPrompts", () => {
    it("replaces prompts with rows from server action", async () => {
      vi.mocked(listPromptsAction).mockResolvedValueOnce([
        makePromptRow("pr1", "My Prompt"),
      ]);
      await useAppStore.getState().loadPrompts();
      expect(useAppStore.getState().prompts[0].title).toBe("My Prompt");
    });
  });
});

// ─── MCP Servers ───────────────────────────────────────────────────────────
describe("EntitySlice — MCP Servers", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  describe("loadMcpServers", () => {
    it("replaces mcpServers with rows from server action", async () => {
      vi.mocked(listMcpServersAction).mockResolvedValueOnce([
        makeMcpRow("m1", "My MCP"),
      ]);
      await useAppStore.getState().loadMcpServers();
      expect(useAppStore.getState().mcpServers[0].name).toBe("My MCP");
    });

    it("preserves isInstalled and installId for installed community servers", async () => {
      vi.mocked(listMcpServersAction).mockResolvedValueOnce([
        { ...makeMcpRow("m1", "Personal MCP"), isInstalled: false },
        {
          ...makeMcpRow("m2", "Community MCP"),
          headers: "[REDACTED]",
          isInstalled: true,
          installId: "inst-123",
        },
      ]);
      await useAppStore.getState().loadMcpServers();
      const servers = useAppStore.getState().mcpServers;
      expect(servers[0].isInstalled).toBe(false);
      expect(servers[0].installId).toBeUndefined();
      expect(servers[1].isInstalled).toBe(true);
      expect(servers[1].installId).toBe("inst-123");
      expect(servers[1].headers).toBe("[REDACTED]");
    });
  });
});

// ─── MED-04 loadError state ────────────────────────────────────────────────
describe("EntitySlice — loadError", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("sets loadError and preserves prior entity data on loader rejection", async () => {
    useAppStore.setState({ projects: [{ id: "p1" }] } as never);
    vi.mocked(listProjectsAction).mockRejectedValueOnce(new Error("boom"));

    await useAppStore.getState().loadProjects();

    expect(useAppStore.getState().loadError).toBe("Failed to load projects");
    expect(useAppStore.getState().projects).toEqual([{ id: "p1" }]);

    // Test Result ok: false with custom error message
    vi.mocked(listProjectsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "Action error loading projects" },
    } as any);
    await useAppStore.getState().loadProjects();
    expect(useAppStore.getState().loadError).toBe("Action error loading projects");

    // Test Result ok: false with no error message (fallback)
    vi.mocked(listProjectsAction).mockResolvedValueOnce({
      ok: false,
      error: {},
    } as any);
    await useAppStore.getState().loadProjects();
    expect(useAppStore.getState().loadError).toBe("Failed to load projects");
  });

  it("clears loadError on successful load", async () => {
    useAppStore.setState({ loadError: "Failed to load projects" });
    vi.mocked(listProjectsAction).mockResolvedValueOnce([makeProjectRow("p1")]);

    await useAppStore.getState().loadProjects();

    expect(useAppStore.getState().loadError).toBeNull();
    expect(useAppStore.getState().projects).toHaveLength(1);
  });

  it("resetEntityState clears loadError", () => {
    useAppStore.setState({ loadError: "Failed to load agents" });
    useAppStore.getState().resetEntityState();
    expect(useAppStore.getState().loadError).toBeNull();
  });

  it("does not reject when the loader fails", async () => {
    vi.mocked(listAgentsAction).mockRejectedValueOnce(new Error("boom"));
    await expect(
      useAppStore.getState().loadAgents(),
    ).resolves.toBe(false);
  });

  it("loaders return true on success and false on { ok: false } or thrown error", async () => {
    vi.mocked(listProjectsAction).mockResolvedValueOnce([makeProjectRow("p1")]);
    await expect(useAppStore.getState().loadProjects()).resolves.toBe(true);

    vi.mocked(listProjectsAction).mockResolvedValueOnce({
      ok: true,
      value: [makeProjectRow("p2")],
    } as never);
    await expect(useAppStore.getState().loadProjects()).resolves.toBe(true);
    expect(useAppStore.getState().projects[0]?.id).toBe("p2");

    vi.mocked(listProjectsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "err" },
    } as never);
    await expect(useAppStore.getState().loadProjects()).resolves.toBe(false);

    vi.mocked(listProjectsAction).mockRejectedValueOnce(new Error("fail"));
    await expect(useAppStore.getState().loadProjects()).resolves.toBe(false);

    vi.mocked(listAgentsAction).mockResolvedValueOnce({
      ok: true,
      value: [],
    } as never);
    await expect(useAppStore.getState().loadAgents()).resolves.toBe(true);

    vi.mocked(listAgentsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "err" },
    } as never);
    await expect(useAppStore.getState().loadAgents()).resolves.toBe(false);

    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({
      ok: true,
      value: { prompts: [], failedCount: 0 },
    } as never);
    await expect(useAppStore.getState().loadMcpPrompts()).resolves.toBe(true);

    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "err" },
    } as never);
    await expect(useAppStore.getState().loadMcpPrompts()).resolves.toBe(false);

    vi.mocked(discoverAllPromptsAction).mockRejectedValueOnce(new Error("fail"));
    await expect(useAppStore.getState().loadMcpPrompts()).resolves.toBe(false);

    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: true,
      value: { id: "us-1", userId: "u1" },
    } as never);
    await expect(useAppStore.getState().loadUserSettings()).resolves.toBe(true);

    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "err" },
    } as never);
    await expect(useAppStore.getState().loadUserSettings()).resolves.toBe(false);

    vi.mocked(getUserSettingsAction).mockRejectedValueOnce(new Error("fail"));
    await expect(useAppStore.getState().loadUserSettings()).resolves.toBe(false);
  });

  it("discards stale resolved data and caught errors when clearHydrationState() runs mid-flight", async () => {
    useAppStore.setState({ ...RESET_STATE, loadError: null, userSettings: null });
    let resolveProjects!: (v: unknown[]) => void;
    vi.mocked(listProjectsAction).mockReturnValueOnce(
      new Promise((r) => {
        resolveProjects = r;
      }) as never,
    );

    const pPromise = useAppStore.getState().loadProjects();
    clearHydrationState();
    resolveProjects([makeProjectRow("stale-p")]);
    await expect(pPromise).resolves.toBe(false);
    expect(useAppStore.getState().projects).toEqual([]);
    expect(useAppStore.getState().loadError).toBeNull();

    let rejectAgents!: (e: Error) => void;
    vi.mocked(listAgentsAction).mockReturnValueOnce(
      new Promise((_r, rej) => {
        rejectAgents = rej;
      }) as never,
    );
    const aPromise = useAppStore.getState().loadAgents();
    clearHydrationState();
    rejectAgents(new Error("stale error"));
    await expect(aPromise).resolves.toBe(false);
    expect(useAppStore.getState().loadError).toBeNull();

    let resolveAgents!: (v: unknown) => void;
    vi.mocked(listAgentsAction).mockReturnValueOnce(
      new Promise((r) => {
        resolveAgents = r;
      }) as never,
    );
    const aResolvePromise = useAppStore.getState().loadAgents();
    clearHydrationState();
    resolveAgents({ ok: true, value: [] });
    await expect(aResolvePromise).resolves.toBe(false);
    expect(useAppStore.getState().agents).toEqual([]);

    let resolveMcp!: (v: unknown) => void;
    vi.mocked(discoverAllPromptsAction).mockReturnValueOnce(
      new Promise((r) => {
        resolveMcp = r;
      }) as never,
    );
    const mPromise = useAppStore.getState().loadMcpPrompts();
    clearHydrationState();
    resolveMcp({ ok: true, value: [{ name: "stale" }] });
    await expect(mPromise).resolves.toBe(false);
    expect(useAppStore.getState().mcpPrompts).toEqual([]);

    let resolveSettings!: (v: unknown) => void;
    vi.mocked(getUserSettingsAction).mockReturnValueOnce(
      new Promise((r) => {
        resolveSettings = r;
      }) as never,
    );
    const sPromise = useAppStore.getState().loadUserSettings();
    clearHydrationState();
    resolveSettings({ ok: true, value: { id: "stale", userId: "u1" } });
    await expect(sPromise).resolves.toBe(false);
    expect(useAppStore.getState().userSettings).toBeNull();
  });

  it("loads, updates, and removes memories and preserves unrelated prompts on deleteAgent", async () => {
    useAppStore.setState({
      ...RESET_STATE,
      prompts: [
        {
          id: "pr-unrelated",
          userId: "u1",
          title: "Unrelated",
          shortcut: "/u",
          content: "hi",
          projectIds: [],
          agentIds: ["other-agent"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });
    useAppStore.getState().deleteAgent("missing-agent");
    expect(useAppStore.getState().prompts[0]?.agentIds).toEqual(["other-agent"]);

    vi.mocked(listMemoriesAction).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "mem-1",
          userId: "u1",
          content: "Likes TypeScript",
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ],
    } as never);
    await expect(useAppStore.getState().loadMemories()).resolves.toBe(true);
    expect(useAppStore.getState().memories).toHaveLength(1);

    useAppStore.getState().updateMemory({
      id: "mem-1",
      userId: "u1",
      content: "Loves TypeScript",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-02"),
    });
    expect(useAppStore.getState().memories[0]?.content).toBe("Loves TypeScript");

    useAppStore.getState().addMemory({
      id: "mem-2",
      userId: "u1",
      content: "Uses Podman",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    });
    useAppStore.getState().updateMemory({
      id: "mem-1",
      userId: "u1",
      content: "Updated again",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-03"),
    });
    useAppStore.getState().removeMemories(["mem-1"]);
    expect(useAppStore.getState().memories.map((m) => m.id)).toEqual(["mem-2"]);
  });
});

// ─── T5.4 reset actions ────────────────────────────────────────────────────
describe("T5.4 resetEntityState clears entity state", () => {
  beforeEach(() => {
    useAppStore.setState(RESET_STATE);
    vi.clearAllMocks();
  });

  it("resets all entity arrays and userSettings to defaults", async () => {
    vi.mocked(listProjectsAction).mockResolvedValueOnce([
      {
        id: "p1",
        userId: "u1",
        name: "P1",
        description: null,
        globalPrompt: null,
        tools: [],
        knowledgebaseId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    await useAppStore.getState().loadProjects();
    expect(useAppStore.getState().projects).toHaveLength(1);
    useAppStore.getState().resetEntityState();
    expect(useAppStore.getState().projects).toHaveLength(0);
    expect(useAppStore.getState().agents).toHaveLength(0);
    expect(useAppStore.getState().prompts).toHaveLength(0);
    expect(useAppStore.getState().mcpServers).toHaveLength(0);
    expect(useAppStore.getState().publicMcpServers).toHaveLength(0);
    expect(useAppStore.getState().workflows).toHaveLength(0);
    expect(useAppStore.getState().mcpPrompts).toHaveLength(0);
    expect(useAppStore.getState().userSettings).toBeNull();
  });

  it("loads, updates, and removes memories and preserves unrelated prompts on deleteAgent", async () => {
    useAppStore.setState({
      ...RESET_STATE,
      prompts: [
        {
          id: "pr-unrelated",
          userId: "u1",
          title: "Unrelated",
          shortcut: "/u",
          content: "hi",
          projectIds: [],
          agentIds: ["other-agent"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });
    useAppStore.getState().deleteAgent("missing-agent");
    expect(useAppStore.getState().prompts[0]?.agentIds).toEqual(["other-agent"]);

    vi.mocked(listMemoriesAction).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "mem-1",
          userId: "u1",
          content: "Likes TypeScript",
          createdAt: new Date("2026-01-01"),
          updatedAt: new Date("2026-01-01"),
        },
      ],
    } as never);
    await expect(useAppStore.getState().loadMemories()).resolves.toBe(true);
    expect(useAppStore.getState().memories).toHaveLength(1);

    useAppStore.getState().updateMemory({
      id: "mem-1",
      userId: "u1",
      content: "Loves TypeScript",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-02"),
    });
    expect(useAppStore.getState().memories[0]?.content).toBe("Loves TypeScript");

    useAppStore.getState().addMemory({
      id: "mem-2",
      userId: "u1",
      content: "Uses Podman",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
    });
    useAppStore.getState().updateMemory({
      id: "mem-1",
      userId: "u1",
      content: "Updated again",
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-03"),
    });
    useAppStore.getState().removeMemories(["mem-1"]);
    expect(useAppStore.getState().memories.map((m) => m.id)).toEqual(["mem-2"]);
  });

  it("resetChatState clears chats", () => {
    useAppStore.setState((s) => ({
      ...s,
      chats: {
        c1: {
          id: "c1",
          title: "Chat",
          projectId: undefined,
          agentId: undefined,
          knowledgebaseId: null,
          updatedAt: new Date(),
          messages: {},
          currentLeafId: null,
        },
      },
    }));
    expect(Object.keys(useAppStore.getState().chats)).toHaveLength(1);
    useAppStore.getState().resetChatState();
    expect(Object.keys(useAppStore.getState().chats)).toHaveLength(0);
  });

  it("loads skills into store", async () => {
    vi.mocked(listSkillsAction).mockResolvedValueOnce([
      {
        id: "sk-1",
        userId: "u1",
        name: "test-skill",
        displayName: "Test Skill",
        description: "Skill Description",
        content: "# Skill",
        files: [{ path: "ref.md", content: "ref" }] as any,
        enabled: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: "sk-2",
        userId: "u1",
        name: "test-skill-no-files",
        displayName: "No Files",
        description: "None",
        content: "# Skill",
        files: null as any,
        enabled: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    await useAppStore.getState().loadSkills();
    const skills = useAppStore.getState().skills;
    expect(skills).toHaveLength(2);
    expect(skills[0].name).toBe("test-skill");
    expect(skills[0].files).toHaveLength(1);
    expect(skills[1].files).toEqual([]);
  });

  it("loads workflows into store with defaults", async () => {
    vi.mocked(listWorkflowsAction).mockResolvedValueOnce([
      {
        id: "wf-1",
        userId: "u1",
        name: "Workflow 1",
        description: "desc",
        globalContext: "context",
        modelId: "gpt-4",
        tools: ["tool-1"],
        skillMode: "dynamic",
        skillIds: [],
        knowledgeBaseIds: ["kb-1"],
        subagentIds: [],
        requiresFileUpload: true,
        canvasConfig: { enabled: true, allowedTypes: ["markdown"], defaultType: "markdown" },
        approvalConfig: { defaultReviewGate: "none", toolApprovalMode: "auto", autoApprovedTools: [] },
        nodeCount: 2,
        hasManualTrigger: true,
        hasWebhookTrigger: false,
        webhookSecret: "super-secret",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
      {
        id: "wf-2",
        userId: "u1",
        name: "Workflow 2",
        description: null,
        globalContext: null,
        modelId: null,
        tools: null,
        skillMode: "dynamic",
        skillIds: null,
        knowledgeBaseIds: null,
        subagentIds: null,
        requiresFileUpload: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    ]);

    await useAppStore.getState().loadWorkflows();
    const workflows = useAppStore.getState().workflows;
    expect(workflows).toHaveLength(2);
    expect(workflows[0].nodeCount).toBe(2);
    expect("webhookSecret" in workflows[0]).toBe(false);
    expect(workflows[0].webhookSecret).toBeUndefined();
    expect(workflows[1].description).toBe("");
    expect(workflows[1].tools).toEqual([]);
  });

  it("loads public MCP servers into store", async () => {
    vi.mocked(listPublicMcpServersAction).mockResolvedValueOnce([
      {
        id: "pub-1",
        name: "Public Server",
        url: "http://pub.example.com",
        headers: null,
        enabled: true,
        isPublic: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    ]);

    await useAppStore.getState().loadPublicMcpServers();
    expect(useAppStore.getState().publicMcpServers).toHaveLength(1);
  });

  it("loads user settings into store", async () => {
    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: true,
      value: {
        userId: "u1",
        theme: "dark",
        defaultModelId: "gpt-4",
      },
    } as any);

    await useAppStore.getState().loadUserSettings();
    expect(useAppStore.getState().userSettings).toEqual({
      userId: "u1",
      theme: "dark",
      defaultModelId: "gpt-4",
    });
  });

  it("loadUserSettings clears loadError on success and sets it on failure", async () => {
    useAppStore.setState({ loadError: "Old error" });
    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: true,
      value: {
        userId: "u1",
        theme: "dark",
        defaultModelId: "gpt-4",
      },
    } as any);

    await useAppStore.getState().loadUserSettings();
    expect(useAppStore.getState().loadError).toBeNull();

    vi.mocked(getUserSettingsAction).mockRejectedValueOnce(new Error("failure"));
    await useAppStore.getState().loadUserSettings();
    expect(useAppStore.getState().loadError).toBe("Failed to load userSettings");

    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "Server error getting settings" },
    } as any);
    await useAppStore.getState().loadUserSettings();
    expect(useAppStore.getState().loadError).toBe("Server error getting settings");

    vi.mocked(getUserSettingsAction).mockResolvedValueOnce({
      ok: false,
      error: {},
    } as any);
    await useAppStore.getState().loadUserSettings();
    expect(useAppStore.getState().loadError).toBe("Failed to load userSettings");
  });

  it("loads MCP prompts into store", async () => {
    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({ ok: true, value: { prompts: [
      {
        name: "prompt-1",
        description: "mcp prompt",
        arguments: [],
        serverName: "S1",
      },
    ], failedCount: 0 } });

    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().mcpPrompts).toHaveLength(1);
  });

  it("loadMcpPrompts clears loadError on success and sets it on failure", async () => {
    useAppStore.setState({ loadError: "Old error" });
    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({ ok: true, value: { prompts: [], failedCount: 0 } });

    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().loadError).toBeNull();

    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({
      ok: true,
      value: { prompts: [
        {
          name: "p1",
          description: "d1",
          arguments: [],
          serverName: "s1",
        },
      ], failedCount: 0 },
    } as any);
    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().mcpPrompts).toHaveLength(1);
    expect(useAppStore.getState().loadError).toBeNull();

    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "Failed discovery" },
    } as any);
    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().loadError).toBe("Failed discovery");

    vi.mocked(discoverAllPromptsAction).mockResolvedValueOnce({
      ok: true,
      value: { prompts: [], failedCount: 1 },
    });
    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().loadError).toBe("Could not load prompts from 1 MCP servers");

    vi.mocked(discoverAllPromptsAction).mockRejectedValueOnce(new Error("failure"));
    await useAppStore.getState().loadMcpPrompts();
    expect(useAppStore.getState().loadError).toBe("Failed to load mcpPrompts");
  });

  it("loadAgents handles Result ok/error envelopes and default guardrails/usage", async () => {
    vi.mocked(listAgentsAction).mockResolvedValueOnce({
      ok: true,
      value: [
        {
          id: "agent-ok",
          userId: "u1",
          name: "Agent OK",
          description: null,
          prompt: null,
          subagentPrompt: null,
          modelId: null,
          knowledgebaseIds: undefined,
          tools: null,
          skillMode: "dynamic",
          skillIds: null,
          promptMode: null,
          promptIds: null,
          subagentIds: undefined,
          guardrails: { maxSteps: 10, scratchpadAccess: false, isolateTools: true },
          usedByCount: 2,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "agent-defaults",
          userId: "u1",
          name: "Agent Defaults",
          description: null,
          prompt: null,
          subagentPrompt: null,
          modelId: null,
          knowledgebaseIds: null,
          tools: null,
          skillMode: "dynamic",
          skillIds: null,
          promptMode: null,
          promptIds: null,
          subagentIds: null,
          guardrails: null,
          usedByCount: undefined,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    } as any);

    await useAppStore.getState().loadAgents();
    expect(useAppStore.getState().loadError).toBeNull();
    const loaded = useAppStore.getState().agents.find((a) => a.id === "agent-ok");
    expect(loaded?.usedByCount).toBe(2);
    expect(loaded?.guardrails?.maxSteps).toBe(10);
    const defaulted = useAppStore
      .getState()
      .agents.find((a) => a.id === "agent-defaults");
    expect(defaulted?.usedByCount).toBe(0);
    expect(defaulted?.reasoningEffort).toBeNull();
    expect(defaulted?.guardrails).toEqual(DEFAULT_AGENT_GUARDRAILS);

    vi.mocked(listAgentsAction).mockResolvedValueOnce({
      ok: false,
      error: { message: "Agent fetch failed" },
    } as any);
    await useAppStore.getState().loadAgents();
    expect(useAppStore.getState().loadError).toBe("Agent fetch failed");

    vi.mocked(listAgentsAction).mockResolvedValueOnce({
      ok: false,
      error: {},
    } as any);
    await useAppStore.getState().loadAgents();
    expect(useAppStore.getState().loadError).toBe("Failed to load agents");
  });

  it("deleteAgent removes agent, strips subagentIds from agents/projects, and unbinds chats", () => {
    useAppStore.setState({
      agents: [
        {
          id: "leaf-1",
          userId: "u1",
          name: "Leaf",
          description: "",
          prompt: "",
          subagentPrompt: "",
          modelId: null,
          knowledgebaseIds: [],
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          subagentIds: [],
          guardrails: DEFAULT_AGENT_GUARDRAILS,
          isBuiltIn: false,
          isOrchestrator: false,
          usedByCount: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "orch-1",
          userId: "u1",
          name: "Orchestrator",
          description: "",
          prompt: "",
          subagentPrompt: "",
          modelId: null,
          knowledgebaseIds: [],
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          subagentIds: ["leaf-1"],
          guardrails: DEFAULT_AGENT_GUARDRAILS,
          isBuiltIn: false,
          isOrchestrator: true,
          usedByCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "unrelated-agent",
          userId: "u1",
          name: "Unrelated",
          description: "",
          prompt: "",
          subagentPrompt: "",
          modelId: null,
          knowledgebaseIds: [],
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          subagentIds: [],
          guardrails: DEFAULT_AGENT_GUARDRAILS,
          isBuiltIn: false,
          isOrchestrator: false,
          usedByCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      projects: [
        {
          id: "proj-with-sub",
          userId: "u1",
          name: "Proj 1",
          description: "",
          globalPrompt: "",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          knowledgebaseId: null,
          subagentIds: ["leaf-1", "other"],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "proj-no-sub",
          userId: "u1",
          name: "Proj 2",
          description: "",
          globalPrompt: "",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          promptMode: "all",
          promptIds: [],
          knowledgebaseId: null,
          subagentIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      workflows: [
        {
          id: "wf-with-sub",
          userId: "u1",
          name: "WF 1",
          description: "",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          knowledgeBaseIds: [],
          subagentIds: ["leaf-1", "other"],
          requiresFileUpload: false,
          canvasConfig: { enabled: true, allowedTypes: ["markdown"], defaultType: "any" },
          approvalConfig: { defaultReviewGate: "none", toolApprovalMode: "auto", autoApprovedTools: [] },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "wf-no-sub",
          userId: "u1",
          name: "WF 2",
          description: "",
          tools: [],
          skillMode: "dynamic",
          skillIds: [],
          knowledgeBaseIds: [],
          subagentIds: ["other"],
          requiresFileUpload: false,
          canvasConfig: { enabled: true, allowedTypes: ["markdown"], defaultType: "any" },
          approvalConfig: { defaultReviewGate: "none", toolApprovalMode: "auto", autoApprovedTools: [] },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      chats: {
        c1: {
          id: "c1",
          title: "Bound",
          agentId: "leaf-1",
          messages: {},
          currentLeafId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        c2: {
          id: "c2",
          title: "Unbound",
          agentId: "other",
          messages: {},
          currentLeafId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    });

    useAppStore.getState().deleteAgent("leaf-1");

    const state = useAppStore.getState();
    expect(state.agents.find((a) => a.id === "leaf-1")).toBeUndefined();
    const orch = state.agents.find((a) => a.id === "orch-1");
    expect(orch?.subagentIds).toEqual([]);
    expect(orch?.isOrchestrator).toBe(false);
    expect(
      state.projects.find((p) => p.id === "proj-with-sub")?.subagentIds,
    ).toEqual(["other"]);
    expect(
      state.projects.find((p) => p.id === "proj-no-sub")?.subagentIds,
    ).toEqual([]);
    expect(
      state.workflows.find((w) => w.id === "wf-with-sub")?.subagentIds,
    ).toEqual(["other"]);
    expect(
      state.workflows.find((w) => w.id === "wf-no-sub")?.subagentIds,
    ).toEqual(["other"]);
    expect(state.chats.c1.agentId).toBeUndefined();
    expect(state.chats.c2.agentId).toBe("other");
  });

  describe("updateUserSettingsState", () => {
    it("does not fabricate a partial row when userSettings is null", () => {
      useAppStore.setState({ userSettings: null });
      useAppStore.getState().updateUserSettingsState({ memoryEnabled: false });
      expect(useAppStore.getState().userSettings).toBeNull();
    });

    it("stores a full row when userSettings is null and id + userId are provided", () => {
      useAppStore.setState({ userSettings: null });
      const fullRow = {
        id: "s-1",
        userId: "u-1",
        globalSystemPrompt: "Hi",
        memoryEnabled: true,
        defaultAutoApprove: false,
      } as any;
      useAppStore.getState().updateUserSettingsState(fullRow);
      expect(useAppStore.getState().userSettings).toEqual(fullRow);
    });

    it("merges partial updates into an existing userSettings row", () => {
      useAppStore.setState({
        userSettings: {
          id: "s-1",
          userId: "u-1",
          globalSystemPrompt: "Existing",
          memoryEnabled: true,
          defaultAutoApprove: false,
        } as any,
      });
      useAppStore.getState().updateUserSettingsState({ memoryEnabled: false });
      expect(useAppStore.getState().userSettings).toMatchObject({
        id: "s-1",
        userId: "u-1",
        globalSystemPrompt: "Existing",
        memoryEnabled: false,
      });
    });
  });
});
