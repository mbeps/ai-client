import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { LINKABLE_BUILT_IN_AGENT_IDS } from "@/config/built-in-agents";
import { agent } from "@/drizzle/schemas/agent-schema";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import {
  workflow,
  workflowEdge,
  workflowNode,
} from "@/drizzle/schemas/workflow-schema";
import { resolveModelRef } from "@/lib/data-transfer/import-entities";
import {
  filterOwnedKbIds,
  remapChatMessages,
  remapIds,
  remapToolIds,
  resolveConflictName,
} from "@/lib/data-transfer/import-helpers";
import { normalizeWorkflowNodeData } from "@/lib/data-transfer/normalize-workflow-node-data";
import { syncWorkflowSchedules } from "@/lib/workflows/sync-workflow-schedules";
import type {
  ImportContext,
  PendingReverseScopeLink,
  PendingScopeLink,
} from "@/types/lib/data-transfer/import-entities";
import type {
  DataExportPayload,
  DataTransferSection,
} from "@/types/schemas/data-transfer/data-transfer";
import {
  DEFAULT_WORKFLOW_APPROVAL_CONFIG,
  DEFAULT_WORKFLOW_CANVAS_CONFIG,
  type WorkflowNode,
  type WorkflowNodeType,
} from "@/types/workflows/workflow";

const BUILT_IN_SUBAGENT_SET = new Set<string>(LINKABLE_BUILT_IN_AGENT_IDS);

/** Combines owned agent IDs with built-in linkable subagent IDs for fallback resolution. */
function buildSubagentFallbackSet(ownedAgentIds: Set<string>): Set<string> {
  return new Set([...ownedAgentIds, ...BUILT_IN_SUBAGENT_SET]);
}

/** Resolves a single entity ID through the import ID map or retains it if already owned. */
function resolveOwnedSingleId(
  rawId: string | null | undefined,
  idMap: Map<string, string>,
  ownedSet: Set<string>,
): string | null {
  if (!rawId) return null;
  return idMap.get(rawId) ?? (ownedSet.has(rawId) ? rawId : null);
}

/**
 * Imports workflows along with their nodes, edges, and schedules, returning
 * any subagent ownership checks that must run after import.
 */
export async function importWorkflows(
  ctx: ImportContext,
  workflows: NonNullable<DataExportPayload["workflows"]>,
  selected: Set<DataTransferSection>,
): Promise<Array<{ name: string; subagentIds: string[] }>> {
  const existingWorkflows = await ctx.tx
    .select()
    .from(workflow)
    .where(eq(workflow.userId, ctx.userId));
  const byName = new Map(existingWorkflows.map((w) => [w.name, w]));
  const usedNames = new Set(existingWorkflows.map((w) => w.name));
  const subagentFallback = buildSubagentFallbackSet(ctx.owned.agentIds);
  const pendingSubagentChecks: Array<{ name: string; subagentIds: string[] }> =
    [];
  let skippedEdges = 0;

  for (const incoming of workflows) {
    const existing = byName.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      ctx.counts.workflows.skipped += 1;
      continue;
    }
    const kbIds = filterOwnedKbIds(incoming.knowledgeBaseIds, ctx);
    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const resolvedModelId = resolveModelRef(
      incoming.modelRef,
      ctx.maps.modelKeyToId,
      ctx.warnings,
      `workflow "${incoming.name}" model`,
    );
    const skillIds =
      isOverwrite && !selected.has("skills") && existing
        ? existing.skillIds
        : remapIds(incoming.skillIds, ctx.maps.skillIdMap, ctx.owned.skillIds);
    const subagentIds =
      isOverwrite && !selected.has("agents") && existing
        ? existing.subagentIds
        : remapIds(incoming.subagentIds, ctx.maps.agentIdMap, subagentFallback);

    const baseVals = {
      description: incoming.description ?? null,
      globalContext: incoming.globalContext ?? null,
      modelId:
        resolvedModelId === undefined
          ? isOverwrite
            ? (existing?.modelId ?? null)
            : null
          : resolvedModelId,
      reasoningEffort: incoming.reasoningEffort ?? null,
      tools: remapToolIds(
        incoming.tools,
        ctx.maps.mcpServerIdMap,
        ctx.owned.mcpServerIds,
      ),
      skillMode: incoming.skillMode ?? "dynamic",
      skillIds,
      knowledgeBaseIds: kbIds,
      subagentIds,
      requiresFileUpload: incoming.requiresFileUpload ?? false,
      canvasConfig: incoming.canvasConfig ?? DEFAULT_WORKFLOW_CANVAS_CONFIG,
      approvalConfig:
        incoming.approvalConfig ?? DEFAULT_WORKFLOW_APPROVAL_CONFIG,
    };

    let targetWorkflowId: string;
    if (isOverwrite && existing) {
      await ctx.tx
        .update(workflow)
        .set({
          ...baseVals,
          webhookSecret:
            existing.webhookSecret ?? crypto.randomBytes(32).toString("hex"),
          updatedAt: new Date(),
        })
        .where(eq(workflow.id, existing.id));
      await ctx.tx
        .delete(workflowNode)
        .where(eq(workflowNode.workflowId, existing.id));
      targetWorkflowId = existing.id;
      ctx.counts.workflows.updated += 1;
    } else {
      const name = usedNames.has(incoming.name)
        ? resolveConflictName(incoming.name, usedNames, "label")
        : incoming.name;
      usedNames.add(name);
      const [created] = await ctx.tx
        .insert(workflow)
        .values({
          userId: ctx.userId,
          name,
          ...baseVals,
          webhookSecret: crypto.randomBytes(32).toString("hex"),
        })
        .returning();
      byName.set(name, created);
      targetWorkflowId = created.id;
      ctx.counts.workflows.created += 1;
    }

    const nodeIdMap = new Map<string, string>();
    const syncedNodes: WorkflowNode[] = [];
    const collectedSubagentIds = new Set<string>(subagentIds);
    if (incoming.nodes && incoming.nodes.length > 0) {
      const nodeRows = incoming.nodes.map((n) => {
        const newId = crypto.randomUUID();
        nodeIdMap.set(n.id, newId);
        const normalizedData = normalizeWorkflowNodeData(
          n.data as unknown as Record<string, unknown>,
          ctx,
          subagentFallback,
          `workflow "${incoming.name}" node "${n.name}" model`,
        );
        if (normalizedData.kind === "ai_step" && normalizedData.subagentIds) {
          for (const id of normalizedData.subagentIds) {
            collectedSubagentIds.add(id);
          }
        }
        return {
          id: newId,
          workflowId: targetWorkflowId,
          type: n.type as WorkflowNodeType,
          name: n.name,
          position: n.position,
          data: normalizedData,
        };
      });
      await ctx.tx.insert(workflowNode).values(nodeRows);
      syncedNodes.push(...nodeRows);
    }
    if (collectedSubagentIds.size > 0) {
      pendingSubagentChecks.push({
        name: incoming.name,
        subagentIds: Array.from(collectedSubagentIds),
      });
    }
    if (isOverwrite || syncedNodes.length > 0) {
      await syncWorkflowSchedules(ctx.tx, targetWorkflowId, syncedNodes);
    }

    if (incoming.edges && incoming.edges.length > 0) {
      const seenEdgeKeys = new Set<string>();
      const edgeRows: (typeof workflowEdge.$inferInsert)[] = [];
      for (const e of incoming.edges) {
        const sourceId = nodeIdMap.get(e.sourceNodeId);
        const targetId = nodeIdMap.get(e.targetNodeId);
        if (!sourceId || !targetId || sourceId === targetId) {
          skippedEdges += 1;
          continue;
        }
        const sourceHandle = e.sourceHandle ?? "main";
        const targetHandle = e.targetHandle ?? "main";
        const tupleKey = `${sourceId}:${targetId}:${sourceHandle}:${targetHandle}`;
        if (seenEdgeKeys.has(tupleKey)) {
          skippedEdges += 1;
          continue;
        }
        seenEdgeKeys.add(tupleKey);
        edgeRows.push({
          id: crypto.randomUUID(),
          workflowId: targetWorkflowId,
          sourceNodeId: sourceId,
          targetNodeId: targetId,
          sourceHandle,
          targetHandle,
        });
      }
      if (edgeRows.length > 0) {
        await ctx.tx.insert(workflowEdge).values(edgeRows);
      }
    }
  }

  if (skippedEdges > 0) {
    ctx.warnings.push(
      `Skipped ${skippedEdges} invalid, duplicate, or self-loop workflow edge(s).`,
    );
  }
  return pendingSubagentChecks;
}

/**
 * Imports chats and their messages, returning pending fork references to remap.
 */
export async function importChats(
  ctx: ImportContext,
  chats: NonNullable<DataExportPayload["chats"]>,
): Promise<{ chatId: string; oldForkId: string }[]> {
  const existingChats = await ctx.tx
    .select()
    .from(chat)
    .where(and(eq(chat.userId, ctx.userId), isNull(chat.workflowId)));
  const byTitle = new Map(existingChats.map((c) => [c.title, c]));
  const forkGroupIdMap = new Map<string, string>();
  const pendingForkRefs: { chatId: string; oldForkId: string }[] = [];

  for (const incoming of chats) {
    const existing = byTitle.get(incoming.title);
    if (existing && ctx.strategy === "skip") {
      if (incoming.id) ctx.maps.chatIdMap.set(incoming.id, existing.id);
      ctx.counts.chats.skipped += 1;
      continue;
    }
    let kbId: string | null = null;
    if (incoming.knowledgebaseId) {
      if (ctx.owned.kbIds.has(incoming.knowledgebaseId)) {
        kbId = incoming.knowledgebaseId;
      } else {
        ctx.strippedKbRefs += 1;
      }
    }
    const projectId = resolveOwnedSingleId(
      incoming.projectId,
      ctx.maps.projectIdMap,
      ctx.owned.projectIds,
    );
    const agentId = resolveOwnedSingleId(
      incoming.agentId,
      ctx.maps.agentIdMap,
      ctx.owned.agentIds,
    );
    let forkGroupId: string | null = null;
    if (incoming.forkGroupId) {
      let mapped = forkGroupIdMap.get(incoming.forkGroupId);
      if (!mapped) {
        mapped = crypto.randomUUID();
        forkGroupIdMap.set(incoming.forkGroupId, mapped);
      }
      forkGroupId = mapped;
    }

    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const targetChatId =
      isOverwrite && existing ? existing.id : crypto.randomUUID();
    const { rows: msgRows, currentLeafId } = remapChatMessages(
      incoming.messages,
      targetChatId,
      incoming.currentLeafId,
    );

    if (isOverwrite && existing) {
      const existingAttachments = await ctx.tx
        .select({ key: attachment.key })
        .from(attachment)
        .innerJoin(message, eq(attachment.messageId, message.id))
        .where(eq(message.chatId, existing.id));
      for (const row of existingAttachments) {
        ctx.orphanedAttachmentKeys.push(row.key);
      }

      await ctx.tx
        .update(chat)
        .set({
          projectId,
          agentId,
          knowledgebaseId: kbId,
          currentLeafId,
          forkGroupId,
          updatedAt: new Date(),
        })
        .where(eq(chat.id, existing.id));
      await ctx.tx
        .delete(subagentScratchpad)
        .where(eq(subagentScratchpad.chatId, existing.id));
      await ctx.tx.delete(message).where(eq(message.chatId, existing.id));
      ctx.counts.chats.updated += 1;
    } else {
      await ctx.tx.insert(chat).values({
        id: targetChatId,
        userId: ctx.userId,
        title: incoming.title,
        projectId,
        agentId,
        knowledgebaseId: kbId,
        currentLeafId,
        forkGroupId,
      });
      ctx.counts.chats.created += 1;
    }

    if (msgRows.length > 0) {
      await ctx.tx.insert(message).values(msgRows);
    }
    if (incoming.id) ctx.maps.chatIdMap.set(incoming.id, targetChatId);
    if (incoming.forkedFromChatId) {
      pendingForkRefs.push({
        chatId: targetChatId,
        oldForkId: incoming.forkedFromChatId,
      });
    }
  }

  return pendingForkRefs;
}

/** Builds the forward scope link update payload (skills, prompts, subagents) for a project or agent. */
function buildScopeUpdate(
  item: PendingScopeLink,
  selected: Set<DataTransferSection>,
  ctx: ImportContext,
  subagentFallback: Set<string>,
): Partial<
  Pick<typeof project.$inferInsert, "skillIds" | "promptIds" | "subagentIds">
> {
  const updates: Partial<
    Pick<typeof project.$inferInsert, "skillIds" | "promptIds" | "subagentIds">
  > = {};
  if (!item.isOverwrite || selected.has("skills")) {
    updates.skillIds = remapIds(
      item.skillIds,
      ctx.maps.skillIdMap,
      ctx.owned.skillIds,
    );
  }
  if (!item.isOverwrite || selected.has("prompts")) {
    updates.promptIds = remapIds(
      item.promptIds,
      ctx.maps.promptIdMap,
      ctx.owned.promptIds,
    );
  }
  if (!item.isOverwrite || selected.has("agents")) {
    updates.subagentIds = remapIds(
      item.subagentIds,
      ctx.maps.agentIdMap,
      subagentFallback,
    );
  }
  return updates;
}

/** Builds the reverse scope link update payload (projects, agents) for a skill or prompt. */
function buildReverseScopeUpdate(
  item: PendingReverseScopeLink,
  selected: Set<DataTransferSection>,
  ctx: ImportContext,
): Partial<Pick<typeof skill.$inferInsert, "projectIds" | "agentIds">> {
  const updates: Partial<
    Pick<typeof skill.$inferInsert, "projectIds" | "agentIds">
  > = {};
  if (!item.isOverwrite || selected.has("projects")) {
    updates.projectIds = remapIds(
      item.projectIds,
      ctx.maps.projectIdMap,
      ctx.owned.projectIds,
    );
  }
  if (!item.isOverwrite || selected.has("agents")) {
    updates.agentIds = remapIds(
      item.agentIds,
      ctx.maps.agentIdMap,
      ctx.owned.agentIds,
    );
  }
  return updates;
}

/**
 * Second pass updating cross-entity foreign ID arrays and chat fork links.
 * On overwrite, skips fields whose target section was not selected so existing links are preserved.
 */
export async function applyCrossEntityLinks(
  ctx: ImportContext,
  selected: Set<DataTransferSection>,
  pending: {
    projects: PendingScopeLink[];
    agents: PendingScopeLink[];
    skills: PendingReverseScopeLink[];
    prompts: PendingReverseScopeLink[];
    forkRefs: { chatId: string; oldForkId: string }[];
  },
): Promise<void> {
  const subagentFallback = buildSubagentFallbackSet(ctx.owned.agentIds);

  for (const p of pending.projects) {
    const updates = buildScopeUpdate(p, selected, ctx, subagentFallback);
    if (Object.keys(updates).length > 0) {
      await ctx.tx.update(project).set(updates).where(eq(project.id, p.id));
    }
  }
  for (const a of pending.agents) {
    const updates = buildScopeUpdate(a, selected, ctx, subagentFallback);
    await ctx.tx.update(agent).set(updates).where(eq(agent.id, a.id));
  }
  for (const s of pending.skills) {
    const updates = buildReverseScopeUpdate(s, selected, ctx);
    if (Object.keys(updates).length > 0) {
      await ctx.tx.update(skill).set(updates).where(eq(skill.id, s.id));
    }
  }
  for (const pr of pending.prompts) {
    const updates = buildReverseScopeUpdate(pr, selected, ctx);
    if (Object.keys(updates).length > 0) {
      await ctx.tx.update(prompt).set(updates).where(eq(prompt.id, pr.id));
    }
  }
  for (const ref of pending.forkRefs) {
    const mappedFork = ctx.maps.chatIdMap.get(ref.oldForkId);
    if (mappedFork) {
      await ctx.tx
        .update(chat)
        .set({ forkedFromChatId: mappedFork })
        .where(eq(chat.id, ref.chatId));
    }
  }
}
