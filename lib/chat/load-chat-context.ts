import { and, eq, inArray, sql } from "drizzle-orm";
import {
  getBuiltInAgentById,
  isBuiltInAgentId,
  LINKABLE_BUILT_IN_AGENT_IDS,
} from "@/config/built-in-agents";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { chat } from "@/drizzle/schemas/chat-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { resolveLinkedSubagents } from "@/lib/agents/resolve-linked-subagents";
import { extractServerIdsFromTools } from "@/lib/chat/extract-server-ids-from-tools";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { retrieveRelevantMemories } from "@/lib/memory/retrieve-relevant-memories";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { can } from "@/lib/permissions/can";
import { getAccess } from "@/lib/permissions/get-access";
import {
  filterSkillRowsForScope,
  resolveContextSkills,
} from "@/lib/skills/resolve-context-skills";
import type { Agent } from "@/types/agent/agent";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { SkillSummary } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";

interface LoadedAgentSummary {
  id: string;
  userId?: string;
  name: string;
  prompt: string | null;
  skillMode: SkillMode;
  skillIds: string[];
  knowledgebaseIds: string[];
  subagentIds: string[];
}

type ChatContext = {
  chatRow: {
    id: string;
    projectId: string | null;
    agentId: string | null;
    knowledgebaseId: string | null;
    workflowId: string | null;
  };
  projectRow: {
    globalPrompt: string | null;
    knowledgebaseId: string | null;
    subagentIds: string[];
    memoryEnabled: boolean;
    autoSaveMemory: boolean;
  } | null;
  activeKbIds: string[];
  kbIsReady: boolean;
  agentRow: LoadedAgentSummary | null;
  skillMode: SkillMode;
  skillIds: string[];
  servers: McpServerConfig[];
  subagentServers: McpServerConfig[];
  availableSkills: SkillSummary[];
  selectedSkills: SkillRow[];
  userSkills?: SkillRow[];
  userMemories: string[];
  projectMemories: string[];
  linkedSubagents: Agent[];
};

async function loadAgentSummary(
  agentId: string | null,
  userId: string,
): Promise<LoadedAgentSummary | null> {
  if (!agentId) return null;
  if (isBuiltInAgentId(agentId)) {
    const builtIn = getBuiltInAgentById(agentId)!;
    return {
      id: builtIn.id,
      name: builtIn.name,
      prompt: builtIn.prompt,
      skillMode: builtIn.skillMode,
      skillIds: builtIn.skillIds,
      knowledgebaseIds: builtIn.knowledgebaseIds,
      subagentIds: builtIn.subagentIds,
    };
  }
  const rows = await db
    .select({
      id: agent.id,
      userId: agent.userId,
      name: agent.name,
      prompt: agent.prompt,
      skillMode: agent.skillMode,
      skillIds: agent.skillIds,
      knowledgebaseIds: agent.knowledgebaseIds,
      subagentIds: agent.subagentIds,
    })
    .from(agent)
    .where(eq(agent.id, agentId))
    .limit(1);
  const found = rows[0];
  if (!found) return null;
  if (found.userId !== userId) {
    const access = await getAccess(userId, "agent", found.id);
    if (!access || !can(access.role, "agent", "use")) return null;
  }
  return found;
}

/**
 * Loads all database context needed for a chat request in minimal queries.
 *
 * @param chatId - Chat UUID
 * @param userId - Authenticated user ID for authorization
 * @param selectedServerIds - Optional MCP server IDs to filter by
 * @param selectedKbIds - Optional knowledge base override from request body
 * @param selectedAgentId - Optional agent override from request body
 * @param selectedSkillIds - Optional skill IDs to manually inject
 * @param selectedSubagentIds - Optional per-chat linked subagent IDs override
 * @param memoryEnabled - Optional pre-fetched or concurrent memory-enabled flag
 * @returns Full chat execution context
 * @author Maruf Bepary
 */
export async function loadChatContext(
  chatId: string,
  userId: string,
  selectedServerIds?: string[],
  selectedKbIds?: string[],
  selectedAgentId?: string,
  selectedSkillIds?: string[],
  selectedSubagentIds?: string[],
  memoryEnabled?: boolean | Promise<boolean>,
  chatOwnerId?: string,
): Promise<ChatContext> {
  const ownerId = chatOwnerId ?? userId;
  const [row] = await db
    .select({
      id: chat.id,
      projectId: chat.projectId,
      agentId: chat.agentId,
      knowledgebaseId: chat.knowledgebaseId,
      workflowId: chat.workflowId,
      projectTableId: project.id,
      projectUserId: project.userId,
      projectGlobalPrompt: project.globalPrompt,
      projectKnowledgebaseId: project.knowledgebaseId,
      projectSkillMode: project.skillMode,
      projectSkillIds: project.skillIds,
      projectSubagentIds: project.subagentIds,
      projectMemoryEnabled: project.memoryEnabled,
      projectAutoSaveMemory: project.autoSaveMemory,
    })
    .from(chat)
    .leftJoin(project, eq(project.id, chat.projectId))
    .where(and(eq(chat.id, chatId), eq(chat.userId, ownerId)));

  if (!row) {
    throw new ChatNotFoundError(chatId);
  }

  const chatRow = {
    id: row.id,
    projectId: row.projectId,
    agentId: row.agentId ?? null,
    knowledgebaseId: row.knowledgebaseId,
    workflowId: row.workflowId ?? null,
  };

  let hasProjectAccess = Boolean(row.projectId && row.projectTableId);
  if (hasProjectAccess && row.projectUserId && row.projectUserId !== ownerId) {
    const projectAccess = await getAccess(ownerId, "project", row.projectId!);
    hasProjectAccess = Boolean(
      projectAccess && can(projectAccess.role, "project", "use"),
    );
  }

  const projectOwnerId =
    hasProjectAccess && row.projectUserId ? row.projectUserId : ownerId;

  const projectRow = hasProjectAccess
    ? {
        globalPrompt: row.projectGlobalPrompt,
        knowledgebaseId: row.projectKnowledgebaseId,
        subagentIds: row.projectSubagentIds ?? [],
        memoryEnabled: row.projectMemoryEnabled ?? true,
        autoSaveMemory: row.projectAutoSaveMemory ?? true,
      }
    : null;

  if (chatRow.workflowId !== null) {
    return {
      chatRow,
      projectRow: null,
      activeKbIds: [],
      kbIsReady: false,
      agentRow: null,
      skillMode: "none",
      skillIds: [],
      servers: [],
      subagentServers: [],
      availableSkills: [],
      selectedSkills: [],
      userMemories: [],
      projectMemories: [],
      linkedSubagents: [],
    };
  }

  const candidateKbIds: string[] =
    selectedKbIds && selectedKbIds.length > 0
      ? selectedKbIds
      : [chatRow.knowledgebaseId ?? projectRow?.knowledgebaseId ?? null].filter(
          (id): id is string => Boolean(id),
        );

  const effectiveAgentId = chatRow.agentId || selectedAgentId || null;

  const kbConfigOwnerId =
    !selectedKbIds?.length && !chatRow.knowledgebaseId && projectRow
      ? projectOwnerId
      : ownerId;

  const [agentRow, servers, kbRows, retrievedMemories] = await Promise.all([
    loadAgentSummary(effectiveAgentId, ownerId),
    loadUserEnabledMcpServers(userId),
    (() => {
      if (candidateKbIds.length === 0) return Promise.resolve([]);
      const kbAccessFilter = sql`(${accessibleWhere("knowledgebase", userId, "use")} or ${eq(knowledgebase.userId, kbConfigOwnerId)})`;
      if (candidateKbIds.length === 1) {
        return db
          .select({
            id: knowledgebase.id,
            indexStatus: knowledgebase.indexStatus,
          })
          .from(knowledgebase)
          .where(and(eq(knowledgebase.id, candidateKbIds[0]), kbAccessFilter))
          .limit(1);
      }
      return db
        .select({
          id: knowledgebase.id,
          indexStatus: knowledgebase.indexStatus,
        })
        .from(knowledgebase)
        .where(and(inArray(knowledgebase.id, candidateKbIds), kbAccessFilter));
    })(),
    retrieveRelevantMemories(userId, {
      projectId: chatRow.projectId,
      memoryEnabled:
        projectRow?.memoryEnabled === false ? false : memoryEnabled,
    }).catch(() => ({ global: [] as string[], project: [] as string[] })),
  ]);

  const agentOwnerId = agentRow?.userId ?? ownerId;
  const skillOwnerId = agentRow?.userId ?? projectOwnerId;

  const extraAgentKbIds =
    !selectedKbIds?.length && agentRow?.knowledgebaseIds?.length
      ? agentRow.knowledgebaseIds.filter((id) => !candidateKbIds.includes(id))
      : [];

  const targetSubagentIds: readonly string[] =
    selectedSubagentIds !== undefined
      ? selectedSubagentIds
      : agentRow && agentRow.subagentIds?.length > 0
        ? agentRow.subagentIds
        : projectRow && projectRow.subagentIds.length > 0
          ? projectRow.subagentIds
          : LINKABLE_BUILT_IN_AGENT_IDS;

  const subagentOwnerId =
    selectedSubagentIds !== undefined
      ? ownerId
      : agentRow && agentRow.subagentIds?.length > 0
        ? agentOwnerId
        : projectRow && projectRow.subagentIds.length > 0
          ? projectOwnerId
          : ownerId;

  const [extraKbRows, userSkills, linkedSubagents] = await Promise.all([
    extraAgentKbIds.length > 0
      ? db
          .select({
            id: knowledgebase.id,
            indexStatus: knowledgebase.indexStatus,
          })
          .from(knowledgebase)
          .where(
            and(
              inArray(knowledgebase.id, extraAgentKbIds),
              eq(knowledgebase.userId, agentOwnerId),
            ),
          )
      : Promise.resolve([]),
    db
      .select()
      .from(skill)
      .where(
        and(eq(skill.userId, skillOwnerId), eq(skill.enabled, true)),
      ) as Promise<SkillRow[]>,
    resolveLinkedSubagents(subagentOwnerId, targetSubagentIds),
  ]);

  const allKbRows = [...kbRows, ...extraKbRows];

  const skillMode: SkillMode =
    agentRow?.skillMode ?? row.projectSkillMode ?? "dynamic";
  const skillIds: string[] = agentRow?.skillIds ?? row.projectSkillIds ?? [];

  const activeKbIds = allKbRows
    .filter((k) => k.indexStatus === "ready")
    .map((k) => k.id);
  const kbIsReady = activeKbIds.length > 0;

  const filteredServers =
    selectedServerIds === undefined
      ? servers
      : selectedServerIds.length === 0
        ? []
        : servers.filter((s) => selectedServerIds.includes(s.id));

  const subagentServerIds = extractServerIdsFromTools(
    linkedSubagents.flatMap((s) => s.tools),
  );
  const subagentServers =
    subagentServerIds.length > 0
      ? servers.filter((s) => subagentServerIds.includes(s.id))
      : [];

  const orchestratorSkills = filterSkillRowsForScope(userSkills, {
    projectId: chatRow.projectId,
    agentId: effectiveAgentId,
  });

  const { availableSkills, selectedSkills } = resolveContextSkills({
    skillMode,
    skillIds,
    userSkills: orchestratorSkills,
    chatSkillIds: selectedSkillIds,
  });

  return {
    chatRow,
    projectRow,
    activeKbIds,
    kbIsReady,
    agentRow,
    skillMode,
    skillIds,
    servers: filteredServers,
    subagentServers,
    availableSkills,
    selectedSkills,
    userSkills,
    userMemories: retrievedMemories.global,
    projectMemories: retrievedMemories.project,
    linkedSubagents,
  };
}

/**
 * Error thrown when the requested chat does not exist or is not owned by the user.
 *
 * @author Maruf Bepary
 */
export class ChatNotFoundError extends Error {
  // fallow-ignore-next-line unused-class-member
  readonly code = "CHAT_NOT_FOUND" as const;
  readonly chatId: string;

  constructor(chatId: string) {
    super(`Chat '${chatId}' not found`);
    this.chatId = chatId;
    this.name = "ChatNotFoundError";
  }
}
