import type { StateCreator } from "zustand";
import { listAgents } from "@/actions/agents/list-agents";
import { listKnowledgebases } from "@/actions/knowledgebases/list-knowledgebases";
import { discoverAllPrompts } from "@/actions/mcp/discover-all-prompts";
import { listMcpServers } from "@/actions/mcp-servers/list-mcp-servers";
import { listPublicMcpServers } from "@/actions/mcp-servers/list-public-mcp-servers";
import { listMemories } from "@/actions/memories/list-memories";
import { listProjects } from "@/actions/projects/list-projects";
import { listPrompts } from "@/actions/prompts/list-prompts";
import { listSkills } from "@/actions/skills/list-skills";
import { getUserSettings } from "@/actions/user-settings/get-user-settings";
import { listWorkflows } from "@/actions/workflows/list-workflows";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import type { AgentRowWithUsage } from "@/types/actions/agents/list-agents";
import type { Agent } from "@/types/agent/agent";
import type { AppState } from "@/types/app/app-state";
import type { AppError } from "@/types/error/app-error";
import type { Result } from "@/types/result";
import type { UserSettingsRow } from "@/types/user/user-settings-row";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
} from "@/types/workflows/workflow";

/**
 * Runs an async store loader guarded by the current hydration epoch so stale
 * responses or errors from a pre-sign-out session never mutate the new session.
 */
async function runEpochGuardedLoad(
  load: (isStale: () => boolean) => Promise<boolean>,
  onError: () => void,
): Promise<boolean> {
  const epoch = getHydrationEpoch();
  const isStale = () => epoch !== getHydrationEpoch();
  try {
    return await load(isStale);
  } catch {
    if (isStale()) return false;
    onError();
    return false;
  }
}

/**
 * Helper to generate standard CRUD loader methods (fetch -> map -> set). Centralises the logic for loading database entries into the Zustand store.
 *
 * @param set - Target set
 * @param key - Target key
 * @param listAction - Target list action
 * @param mapper - Target mapper
 * @returns Loader returning true on success or false on failure/stale epoch
 * @author Maruf Bepary
 */
const createEntityLoader = <K extends keyof AppState, R>(
  set: (state: Partial<AppState>) => void,
  key: K,
  listAction: () => Promise<R[] | Result<R[], AppError>>,
  mapper: (row: R) => AppState[K] extends (infer T)[] ? T : never,
) => {
  return () =>
    runEpochGuardedLoad(
      async (isStale) => {
        const res = await listAction();
        if (isStale()) return false;
        if (res && typeof res === "object" && "ok" in res) {
          if (!res.ok) {
            set({
              loadError: res.error?.message || `Failed to load ${String(key)}`,
            });
            return false;
          }
          set({
            [key]: res.value.map(mapper),
            loadError: null,
          } as Partial<AppState>);
          return true;
        }
        set({
          [key]: (res as R[]).map(mapper),
          loadError: null,
        } as Partial<AppState>);
        return true;
      },
      () => {
        // ponytail: single shared error field; per-entity errors only if needed later
        set({ loadError: `Failed to load ${String(key)}` });
      },
    );
};

/**
 * Represents entity slice.
 *
 * @author Maruf Bepary
 */
type EntitySlice = Pick<
  AppState,
  | "projects"
  | "agents"
  | "prompts"
  | "skills"
  | "knowledgebases"
  | "memories"
  | "userSettings"
  | "mcpServers"
  | "publicMcpServers"
  | "workflows"
  | "mcpPrompts"
  | "loadError"
  | "loadWorkflows"
  | "loadProjects"
  | "loadAgents"
  | "deleteAgent"
  | "loadPrompts"
  | "loadSkills"
  | "loadKnowledgebases"
  | "loadMemories"
  | "addMemory"
  | "updateMemory"
  | "removeMemories"
  | "loadUserSettings"
  | "updateUserSettingsState"
  | "loadMcpServers"
  | "loadPublicMcpServers"
  | "loadMcpPrompts"
  | "resetEntityState"
>;

/**
 * Creates entity slice.
 *
 * @param set - Target set
 * @returns The resolved result
 * @author Maruf Bepary
 */
export const createEntitySlice: StateCreator<AppState, [], [], EntitySlice> = (
  set,
) => ({
  projects: [],
  agents: [],
  prompts: [],
  skills: [],
  knowledgebases: [],
  memories: [],
  userSettings: null,
  mcpServers: [],
  publicMcpServers: [],
  workflows: [],
  mcpPrompts: [],
  loadError: null,

  loadMcpPrompts: () =>
    runEpochGuardedLoad(
      async (isStale) => {
        const res = await discoverAllPrompts();
        if (isStale()) return false;
        if (res && typeof res === "object" && "ok" in res) {
          if (!res.ok) {
            set({
              loadError: res.error.message || "Failed to load mcpPrompts",
            });
            return false;
          }
          set({ mcpPrompts: res.value, loadError: null });
          return true;
        }
        set({ mcpPrompts: res as AppState["mcpPrompts"], loadError: null });
        return true;
      },
      () => {
        set({ loadError: "Failed to load mcpPrompts" });
      },
    ),

  loadUserSettings: () =>
    runEpochGuardedLoad(
      async (isStale) => {
        const res = await getUserSettings();
        if (isStale()) return false;
        if (!res.ok) {
          set({
            loadError: res.error.message || "Failed to load userSettings",
          });
          return false;
        }
        set({ userSettings: res.value, loadError: null });
        return true;
      },
      () => {
        set({ loadError: "Failed to load userSettings" });
      },
    ),

  updateUserSettingsState: (settings) => {
    set((state) => {
      if (state.userSettings) {
        return {
          userSettings: {
            ...state.userSettings,
            ...settings,
          } as UserSettingsRow,
        };
      }
      if (settings.id && settings.userId) {
        return {
          userSettings: { ...settings } as UserSettingsRow,
        };
      }
      return { userSettings: null };
    });
  },

  loadProjects: createEntityLoader(set, "projects", listProjects, (row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description ?? "",
    globalPrompt: row.globalPrompt ?? "",
    tools: row.tools ?? [],
    skillMode: row.skillMode as "dynamic" | "none" | "specific",
    skillIds: row.skillIds ?? [],
    promptMode: (row.promptMode as "all" | "none" | "specific") ?? "all",
    promptIds: row.promptIds ?? [],
    subagentIds: row.subagentIds ?? [],
    memoryEnabled: row.memoryEnabled ?? true,
    autoSaveMemory: row.autoSaveMemory ?? true,
    knowledgebaseId: row.knowledgebaseId ?? null,
    ...(row.access ? { access: row.access } : {}),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  })),

  loadWorkflows: createEntityLoader(set, "workflows", listWorkflows, (row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description ?? "",
    globalContext: row.globalContext ?? undefined,
    modelId: row.modelId ?? undefined,
    tools: row.tools ?? [],
    skillMode: row.skillMode as "dynamic" | "none" | "specific",
    skillIds: row.skillIds ?? [],
    knowledgeBaseIds: row.knowledgeBaseIds ?? [],
    subagentIds: row.subagentIds ?? [],
    requiresFileUpload: Boolean(row.requiresFileUpload),
    canvasConfig: row.canvasConfig ?? DEFAULT_WORKFLOW_CANVAS_CONFIG,
    approvalConfig: row.approvalConfig ?? DEFAULT_WORKFLOW_APPROVAL_CONFIG,
    nodeCount: row.nodeCount ?? 0,
    hasManualTrigger: Boolean(row.hasManualTrigger),
    hasWebhookTrigger: Boolean(row.hasWebhookTrigger),
    hasScheduleTrigger: Boolean(row.hasScheduleTrigger),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  })),

  loadAgents: () => {
    const mapAgentRow = (row: AgentRowWithUsage): Agent => {
      const subagentIds = row.subagentIds ?? [];
      return {
        id: row.id,
        userId: row.userId,
        name: row.name,
        description: row.description ?? "",
        prompt: row.prompt ?? "",
        subagentPrompt: row.subagentPrompt ?? "",
        modelId: row.modelId ?? null,
        reasoningEffort: row.reasoningEffort ?? null,
        knowledgebaseIds: row.knowledgebaseIds ?? [],
        tools: row.tools ?? [],
        skillMode: row.skillMode as "dynamic" | "none" | "specific",
        skillIds: row.skillIds ?? [],
        promptMode: (row.promptMode as "all" | "none" | "specific") ?? "all",
        promptIds: row.promptIds ?? [],
        subagentIds,
        guardrails: row.guardrails ?? DEFAULT_AGENT_GUARDRAILS,
        isBuiltIn: false,
        isOrchestrator: subagentIds.length > 0,
        usedByCount: row.usedByCount ?? 0,
        ...(row.access ? { access: row.access } : {}),
        createdAt: new Date(row.createdAt),
        updatedAt: new Date(row.updatedAt),
      };
    };

    return runEpochGuardedLoad(
      async (isStale) => {
        const res = await listAgents();
        if (isStale()) return false;
        if (res && typeof res === "object" && "ok" in res) {
          if (!res.ok) {
            set({ loadError: res.error?.message || "Failed to load agents" });
            return false;
          }
          set({
            agents: [...res.value.map(mapAgentRow), ...BUILT_IN_AGENTS],
            loadError: null,
          });
          return true;
        }
        set({
          agents: [
            ...(res as AgentRowWithUsage[]).map(mapAgentRow),
            ...BUILT_IN_AGENTS,
          ],
          loadError: null,
        });
        return true;
      },
      () => {
        set({ loadError: "Failed to load agents" });
      },
    );
  },

  deleteAgent: (agentId) => {
    set((state) => {
      const nextAgents = state.agents
        .filter((a) => a.id !== agentId)
        .map((a) => {
          const filtered = a.subagentIds.filter((id) => id !== agentId);
          if (filtered.length === a.subagentIds.length) return a;
          return {
            ...a,
            subagentIds: filtered,
            isOrchestrator: filtered.length > 0,
          };
        });

      const nextProjects = state.projects.map((p) => {
        if (!p.subagentIds?.includes(agentId)) return p;
        return {
          ...p,
          subagentIds: p.subagentIds.filter((id) => id !== agentId),
        };
      });

      const nextChats = { ...state.chats };
      for (const [chatId, chat] of Object.entries(nextChats)) {
        if (chat.agentId === agentId) {
          nextChats[chatId] = {
            ...chat,
            agentId: undefined,
          };
        }
      }

      const nextPrompts = state.prompts.map((p) => {
        if (!p.agentIds?.includes(agentId)) {
          return p;
        }
        return {
          ...p,
          agentIds: p.agentIds.filter((id) => id !== agentId),
        };
      });

      const nextSkills = state.skills.map((s) => {
        if (!s.agentIds?.includes(agentId)) {
          return s;
        }
        return {
          ...s,
          agentIds: s.agentIds.filter((id) => id !== agentId),
        };
      });

      const nextWorkflows = state.workflows.map((w) => {
        if (!w.subagentIds?.includes(agentId)) return w;
        return {
          ...w,
          subagentIds: w.subagentIds.filter((id) => id !== agentId),
        };
      });

      return {
        agents: nextAgents,
        projects: nextProjects,
        workflows: nextWorkflows,
        chats: nextChats,
        prompts: nextPrompts,
        skills: nextSkills,
      };
    });
  },

  loadPrompts: createEntityLoader(set, "prompts", listPrompts, (row) => ({
    id: row.id,
    userId: row.userId,
    title: row.title,
    shortcut: row.shortcut,
    content: row.content,
    projectIds: row.projectIds ?? [],
    agentIds: row.agentIds ?? [],
    access: row.access,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  })),

  loadSkills: createEntityLoader(set, "skills", listSkills, (row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    displayName: row.displayName,
    description: row.description,
    content: row.content,
    files: (row.files as AppState["skills"][number]["files"]) ?? [],
    enabled: row.enabled,
    projectIds: row.projectIds ?? [],
    agentIds: row.agentIds ?? [],
    access: row.access,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  })),

  loadKnowledgebases: createEntityLoader(
    set,
    "knowledgebases",
    listKnowledgebases,
    (row) => row,
  ),

  loadMcpServers: createEntityLoader(
    set,
    "mcpServers",
    listMcpServers,
    (r) => ({
      id: r.id,
      userId: r.userId,
      name: r.name,
      url: r.url,
      authType:
        (r.authType as AppState["mcpServers"][number]["authType"]) ?? "none",
      headers: r.headers ?? undefined,
      oauthClientId: r.oauthClientId ?? undefined,
      oauthClientSecret: r.oauthClientSecret ?? undefined,
      oauthScope: r.oauthScope ?? undefined,
      oauthConnected: r.oauthConnected ?? false,
      enabled: r.enabled,
      alwaysOn: Boolean(r.alwaysOn),
      isPublic: r.isPublic,
      autoApprovedTools: r.autoApprovedTools ?? [],
      blockedTools: r.blockedTools ?? [],
      isInstalled: r.isInstalled,
      installId: r.installId,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }),
  ),

  loadPublicMcpServers: createEntityLoader(
    set,
    "publicMcpServers",
    listPublicMcpServers,
    (r) =>
      ({
        ...r,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      }) as AppState["publicMcpServers"][number],
  ),

  loadMemories: createEntityLoader(set, "memories", listMemories, (row) => ({
    id: row.id,
    userId: row.userId,
    projectId: row.projectId ?? null,
    content: row.content,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  })),

  addMemory: (memory) =>
    set((state) => ({
      memories: [memory, ...state.memories.filter((m) => m.id !== memory.id)],
    })),

  updateMemory: (memory) =>
    set((state) => ({
      memories: [memory, ...state.memories.filter((m) => m.id !== memory.id)],
    })),

  removeMemories: (ids) =>
    set((state) => ({
      memories: state.memories.filter((m) => !ids.includes(m.id)),
    })),

  resetEntityState: () => {
    set({
      projects: [],
      agents: [],
      prompts: [],
      skills: [],
      knowledgebases: [],
      memories: [],
      mcpServers: [],
      publicMcpServers: [],
      workflows: [],
      mcpPrompts: [],
      userSettings: null,
      loadError: null,
    });
  },
});
