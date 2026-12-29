import { redirect } from "next/navigation";
import { listAgents } from "@/actions/agents/list-agents";
import { listChats } from "@/actions/chats/list-chats";
import { listProjects } from "@/actions/projects/list-projects";
import { SearchClient } from "@/app/(main)/search/_components/search-client";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import { mapAgentRowToEntity } from "@/lib/agents/map-agent-row";
import { ERROR_CODE } from "@/lib/error/error-code";
import type { AgentRowWithUsage } from "@/types/actions/agents/list-agents";
import type { ChatRow } from "@/types/chat/chat-row";
import type { ProjectRow } from "@/types/project/project-row";

/**
 * Global search page: Unified interface for finding chats, projects, and agents.
 *
 * Route: /search. Server component fetching all user resources in parallel.
 * Aggregates chats, projects, and agents into single searchable list with
 * type-based filtering (all, chat, project, agent). Protected route.
 *
 * @author Maruf Bepary
 */
export default async function SearchPage() {
  const [chatRes, projectRes, agentRes] = await Promise.all([
    listChats({ includeWorkflowChats: true }),
    listProjects(),
    listAgents(),
  ]);

  const unavailableSources: string[] = [];
  for (const [label, result] of [
    ["chats", chatRes],
    ["projects", projectRes],
    ["custom agents", agentRes],
  ] as const) {
    if (result.ok) continue;
    if (result.error.code === ERROR_CODE.UNAUTHORIZED)
      redirect(ROUTES.AUTH.LOGIN.path);
    unavailableSources.push(label);
  }

  const chatRows: ChatRow[] = chatRes.ok ? chatRes.value : [];
  const projectRows: ProjectRow[] = projectRes.ok ? projectRes.value : [];
  const agentRows: AgentRowWithUsage[] = agentRes.ok ? agentRes.value : [];

  const chats = chatRows.map((row) => ({
    id: row.id,
    title: row.title,
    projectId: row.projectId ?? undefined,
    agentId: row.agentId ?? undefined,
    workflowId: row.workflowId ?? undefined,
    knowledgebaseId: row.knowledgebaseId ?? null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    messages: {},
    currentLeafId: row.currentLeafId ?? null,
  }));
  const projects = projectRows.map((row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description ?? "",
    globalPrompt: row.globalPrompt ?? "",
    tools: row.tools ?? [],
    skillMode: row.skillMode as "dynamic" | "none" | "specific",
    skillIds: row.skillIds ?? [],
    promptMode: (row.promptMode ?? "all") as "all" | "none" | "specific",
    promptIds: row.promptIds ?? [],
    knowledgebaseId: row.knowledgebaseId ?? null,
    subagentIds: row.subagentIds ?? [],
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  }));
  const userAgents = agentRows.map((row) => ({
    ...mapAgentRowToEntity(row),
    usedByCount: row.usedByCount ?? 0,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  }));
  const agents = [...BUILT_IN_AGENTS, ...userAgents];

  return (
    <SearchClient
      initialChats={chats}
      initialProjects={projects}
      initialAgents={agents}
      unavailableSources={unavailableSources}
    />
  );
}
