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

/**
 * Lightweight agent projection loaded for chat context resolution.
 */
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

/**
 * Resolved chat runtime context including project, agent, KB, skills, MCP servers, and memories.
 */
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
    skillMode: SkillMode | null;
    skillIds: string[];
    subagentIds: string[];
    memoryEnabled: boolean;
    autoSaveMemory: boolean;
  } | null;
  activeKbIds: string[];
  configKbIds: string[];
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

/**
 * Joined row shape combining chat columns with optional project columns.
 */
interface JoinedChatProjectRow {
  projectId: string | null;
  projectTableId: string | null;
  projectUserId: string | null;
  projectGlobalPrompt: string | null;
  projectKnowledgebaseId: string | null;
  projectSkillMode: SkillMode | null;
  projectSkillIds: string[] | null;
  projectSubagentIds: string[] | null;
  projectMemoryEnabled: boolean | null;
  projectAutoSaveMemory: boolean | null;
}

/**
 * Checks whether the chat owner can use the linked project and returns its effective owner ID and projection.
 */
async function loadProjectAccess(row: JoinedChatProjectRow, ownerId: string) {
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
        skillMode: row.projectSkillMode ?? null,
        skillIds: row.projectSkillIds ?? [],
        subagentIds: row.projectSubagentIds ?? [],
        memoryEnabled: row.projectMemoryEnabled ?? true,
        autoSaveMemory: row.projectAutoSaveMemory ?? true,
      }
    : null;
  return { hasProjectAccess, projectOwnerId, projectRow };
}

/**
 * Queries knowledge base IDs and index statuses accessible to the actor or config owner.
 */
function queryChatKbRows(
  candidateKbIds: string[],
  userId: string,
  kbConfigOwnerId: string | null,
) {
  if (candidateKbIds.length === 0) return Promise.resolve([]);
  // Actor overrides (`kbConfigOwnerId === null`) resolve strictly under the acting user.
  const kbAccessFilter = kbConfigOwnerId
    ? sql`(${accessibleWhere("knowledgebase", userId, "use")} or ${eq(knowledgebase.userId, kbConfigOwnerId)})`
    : accessibleWhere("knowledgebase", userId, "use");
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
}

/**
 * Fetches enabled skills available to the acting user and, when different, the skill config owner.
 */
async function resolveChatSkillPool(
  userId: string,
  skillOwnerId: string,
): Promise<{ actorSkills: SkillRow[]; ownerSkills: SkillRow[] }> {
  const actorQuery = db
    .select()
    .from(skill)
    .where(
      and(accessibleWhere("skill", userId, "use"), eq(skill.enabled, true)),
    ) as Promise<SkillRow[]>;

  if (skillOwnerId === userId) {
    const actorSkills = await actorQuery;
    return { actorSkills, ownerSkills: actorSkills };
  }

  const [actorSkills, ownerSkills] = await Promise.all([
    actorQuery,
    db
      .select()
      .from(skill)
      .where(
        and(eq(skill.userId, skillOwnerId), eq(skill.enabled, true)),
      ) as Promise<SkillRow[]>,
  ]);
  return { actorSkills, ownerSkills };
}

/**
 * Merges two skill arrays while deduplicating by `id`, preserving `primary` order.
 */
function mergeSkillsById(primary: SkillRow[], extra: SkillRow[]): SkillRow[] {
  const seen = new Set(primary.map((s) => s.id));
  const merged = [...primary];
  for (const s of extra) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      merged.push(s);
    }
  }
  return merged;
}

/**
 * Loads a built-in or user-accessible agent summary by ID.
 */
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
 * Returns an empty `ChatContext` placeholder for workflow-owned chats.
 */
function buildEmptyWorkflowChatContext(
  chatRow: ChatContext["chatRow"],
): ChatContext {
  return {
    chatRow,
    projectRow: null,
    activeKbIds: [],
    configKbIds: [],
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

/**
 * Determines which subagent IDs and owner context apply for the chat turn.
 */
function resolveTargetSubagentConfig(params: {
  selectedSubagentIds?: string[];
  agentRow: LoadedAgentSummary | null;
  agentOwnerId: string;
  projectRow: ChatContext["projectRow"];
  projectOwnerId: string;
  userId: string;
}): { targetSubagentIds: readonly string[]; subagentOwnerId: string } {
  const {
    selectedSubagentIds,
    agentRow,
    agentOwnerId,
    projectRow,
    projectOwnerId,
    userId,
  } = params;
  if (selectedSubagentIds !== undefined) {
    return { targetSubagentIds: selectedSubagentIds, subagentOwnerId: userId };
  }
  if (agentRow && agentRow.subagentIds?.length > 0) {
    return {
      targetSubagentIds: agentRow.subagentIds,
      subagentOwnerId: agentOwnerId,
    };
  }
  if (projectRow && projectRow.subagentIds.length > 0) {
    return {
      targetSubagentIds: projectRow.subagentIds,
      subagentOwnerId: projectOwnerId,
    };
  }
  return {
    targetSubagentIds: LINKABLE_BUILT_IN_AGENT_IDS,
    subagentOwnerId: userId,
  };
}

/**
 * Queries additional knowledge bases owned by the selected agent's owner.
 */
function queryExtraAgentKbRows(
  extraAgentKbIds: string[],
  agentOwnerId: string,
) {
  if (extraAgentKbIds.length === 0) return Promise.resolve([]);
  return db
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
    );
}

/**
 * Resolves the available, selected, and user-level skill lists for a chat turn.
 */
function resolveEffectiveChatSkills(params: {
  userId: string;
  skillOwnerId: string;
  actorSkills: SkillRow[];
  ownerSkills: SkillRow[];
  skillMode: SkillMode;
  skillIds: string[];
  projectId: string | null;
  effectiveAgentId: string | null;
  selectedSkillIds?: string[];
  linkedSubagents: Agent[];
}) {
  const {
    userId,
    skillOwnerId,
    actorSkills,
    ownerSkills,
    skillMode,
    skillIds,
    projectId,
    effectiveAgentId,
    selectedSkillIds,
    linkedSubagents,
  } = params;
  const scopedActorSkills = filterSkillRowsForScope(actorSkills, {
    projectId,
    agentId: effectiveAgentId,
  });

  // In `specific` mode, owner-configured skillIds may reference owner skills
  // even when not separately shared with the actor; actor overrides never do.
  const skillPool =
    skillOwnerId !== userId && skillMode === "specific"
      ? mergeSkillsById(
          scopedActorSkills,
          ownerSkills.filter(
            (s) => skillIds.includes(s.id) || skillIds.includes(s.name),
          ),
        )
      : scopedActorSkills;

  const { availableSkills, selectedSkills } = resolveContextSkills({
    skillMode,
    skillIds,
    userSkills: skillPool,
    chatSkillIds: selectedSkillIds,
  });

  const linkedSubagentIds = new Set(linkedSubagents.map((s) => s.id));
  const linkedSubagentSkillRefs = new Set(
    linkedSubagents.flatMap((s) => s.skillIds),
  );
  const userSkills =
    skillOwnerId !== userId
      ? mergeSkillsById(
          actorSkills,
          ownerSkills.filter(
            (s) =>
              (skillMode === "specific" &&
                (skillIds.includes(s.id) || skillIds.includes(s.name))) ||
              (s.agentIds ?? []).some((id) => linkedSubagentIds.has(id)) ||
              linkedSubagentSkillRefs.has(s.id) ||
              linkedSubagentSkillRefs.has(s.name),
          ),
        )
      : actorSkills;

  return { availableSkills, selectedSkills, userSkills };
}

/**
 * Filters MCP server configs by explicit chat selection and linked subagent tool references.
 */
function filterChatMcpServers(
  servers: McpServerConfig[],
  selectedServerIds: string[] | undefined,
  linkedSubagents: Agent[],
) {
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

  return { filteredServers, subagentServers };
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

  const chatRow: ChatContext["chatRow"] = {
    id: row.id,
    projectId: row.projectId,
    agentId: row.agentId ?? null,
    knowledgebaseId: row.knowledgebaseId,
    workflowId: row.workflowId ?? null,
  };

  const { hasProjectAccess, projectOwnerId, projectRow } =
    await loadProjectAccess(row, ownerId);

  if (chatRow.workflowId !== null) {
    return buildEmptyWorkflowChatContext(chatRow);
  }

  const hasSelectedKbOverride = Boolean(
    selectedKbIds && selectedKbIds.length > 0,
  );
  const candidateKbIds: string[] = hasSelectedKbOverride
    ? selectedKbIds!
    : [chatRow.knowledgebaseId ?? projectRow?.knowledgebaseId ?? null].filter(
        (id): id is string => Boolean(id),
      );

  const effectiveAgentId = chatRow.agentId || selectedAgentId || null;
  // Persisted chat agent resolves under the chat owner; request override resolves under actor.
  const agentLookupUserId = chatRow.agentId ? ownerId : userId;

  const kbConfigOwnerId = hasSelectedKbOverride
    ? null
    : !chatRow.knowledgebaseId && projectRow
      ? projectOwnerId
      : ownerId;

  const [agentRow, servers, kbRows, retrievedMemories] = await Promise.all([
    loadAgentSummary(effectiveAgentId, agentLookupUserId),
    loadUserEnabledMcpServers(userId),
    queryChatKbRows(candidateKbIds, userId, kbConfigOwnerId),
    retrieveRelevantMemories(userId, {
      projectId: hasProjectAccess ? chatRow.projectId : null,
      memoryEnabled:
        projectRow?.memoryEnabled === false ? false : memoryEnabled,
    }).catch(() => ({ global: [] as string[], project: [] as string[] })),
  ]);

  const agentOwnerId = agentRow?.userId ?? agentLookupUserId;
  const skillOwnerId = agentRow?.userId ?? projectOwnerId;

  const extraAgentKbIds =
    !hasSelectedKbOverride && agentRow?.knowledgebaseIds?.length
      ? agentRow.knowledgebaseIds.filter((id) => !candidateKbIds.includes(id))
      : [];

  const { targetSubagentIds, subagentOwnerId } = resolveTargetSubagentConfig({
    selectedSubagentIds,
    agentRow,
    agentOwnerId,
    projectRow,
    projectOwnerId,
    userId,
  });

  const [extraKbRows, { actorSkills, ownerSkills }, linkedSubagents] =
    await Promise.all([
      queryExtraAgentKbRows(extraAgentKbIds, agentOwnerId),
      resolveChatSkillPool(userId, skillOwnerId),
      resolveLinkedSubagents(subagentOwnerId, targetSubagentIds),
    ]);

  const allKbRows = [...kbRows, ...extraKbRows];
  const configKbIds = [...(kbConfigOwnerId ? kbRows : []), ...extraKbRows].map(
    (k) => k.id,
  );
  const activeKbIds = allKbRows
    .filter((k) => k.indexStatus === "ready")
    .map((k) => k.id);

  const skillMode: SkillMode =
    agentRow?.skillMode ?? projectRow?.skillMode ?? "dynamic";
  const skillIds: string[] = agentRow?.skillIds ?? projectRow?.skillIds ?? [];

  const { filteredServers, subagentServers } = filterChatMcpServers(
    servers,
    selectedServerIds,
    linkedSubagents,
  );

  const { availableSkills, selectedSkills, userSkills } =
    resolveEffectiveChatSkills({
      userId,
      skillOwnerId,
      actorSkills,
      ownerSkills,
      skillMode,
      skillIds,
      projectId: hasProjectAccess ? chatRow.projectId : null,
      effectiveAgentId,
      selectedSkillIds,
      linkedSubagents,
    });

  return {
    chatRow,
    projectRow,
    activeKbIds,
    configKbIds,
    kbIsReady: activeKbIds.length > 0,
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
