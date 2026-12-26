import { eq } from "drizzle-orm";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import { UI_TEMPLATE_NAME_MAX_LENGTH } from "@/config/ui-templates";
import { agent } from "@/drizzle/schemas/agent-schema";
import { mcpServer } from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { resolveConflictName } from "@/lib/data-transfer/import-helpers";
import {
  assertSkillBodyWithinBudget,
  assertSkillBundleWithinBudget,
} from "@/schemas/skill/skill-file";
import { scrubDefaultStateValues } from "@/schemas/ui-template/ui-template-schema";
import type {
  ImportContext,
  PendingReverseScopeLink,
  PendingScopeLink,
} from "@/types/lib/data-transfer/import-entities";
import type {
  DataExportPayload,
  PortableModelRef,
} from "@/types/schemas/data-transfer/data-transfer";

/**
 * Resolves a portable `{ providerName, modelId }` reference against imported/existing models.
 * Returns `undefined` when absent so callers preserve existing values, and `null` when
 * explicitly null or unresolvable (after recording a warning).
 */
export function resolveModelRef(
  ref: PortableModelRef | null | undefined,
  modelKeyToId: Map<string, string>,
  warnings: string[],
  label: string,
): string | null | undefined {
  if (ref === undefined) return undefined;
  if (ref === null) return null;
  const resolved = modelKeyToId.get(`${ref.providerName}::${ref.modelId}`);
  if (!resolved) {
    warnings.push(
      `Unresolved ${label} reference "${ref.providerName}/${ref.modelId}" was cleared.`,
    );
    return null;
  }
  return resolved;
}

/** Resolves a portable setting model reference, falling back to the existing value when omitted. */
function resolveSettingModelField(
  ref: PortableModelRef | null | undefined,
  existingValue: string | null | undefined,
  ctx: ImportContext,
  label: string,
): string | null {
  const resolved = resolveModelRef(
    ref,
    ctx.maps.modelKeyToId,
    ctx.warnings,
    label,
  );
  return resolved === undefined ? (existingValue ?? null) : resolved;
}

/**
 * Imports user settings into the transaction, applying the active conflict strategy.
 */
export async function importSettings(
  ctx: ImportContext,
  incoming: NonNullable<DataExportPayload["settings"]>,
): Promise<void> {
  const [existing] = await ctx.tx
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, ctx.userId));
  if (existing && ctx.strategy === "skip") {
    ctx.counts.settings.skipped += 1;
    return;
  }

  const values = {
    globalSystemPrompt:
      incoming.globalSystemPrompt ?? existing?.globalSystemPrompt ?? null,
    defaultChatModelId: resolveSettingModelField(
      incoming.defaultChatModelRef,
      existing?.defaultChatModelId,
      ctx,
      "default chat model",
    ),
    defaultEmbeddingModelId: resolveSettingModelField(
      incoming.defaultEmbeddingModelRef,
      existing?.defaultEmbeddingModelId,
      ctx,
      "default embedding model",
    ),
    defaultKbModelId: resolveSettingModelField(
      incoming.defaultKbModelRef,
      existing?.defaultKbModelId,
      ctx,
      "default KB model",
    ),
    defaultOcrModelId: resolveSettingModelField(
      incoming.defaultOcrModelRef,
      existing?.defaultOcrModelId,
      ctx,
      "default OCR model",
    ),
    memoryEnabled: incoming.memoryEnabled ?? existing?.memoryEnabled ?? true,
    defaultAutoApprove:
      incoming.defaultAutoApprove ?? existing?.defaultAutoApprove ?? false,
    internalToolApprovals:
      incoming.internalToolApprovals ?? existing?.internalToolApprovals ?? null,
  };

  if (existing) {
    await ctx.tx
      .update(userSettings)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(userSettings.id, existing.id));
    ctx.counts.settings.updated += 1;
  } else {
    await ctx.tx.insert(userSettings).values({ userId: ctx.userId, ...values });
    ctx.counts.settings.created += 1;
  }
}

/** Records an imported entity's old-to-new ID mapping when an incoming ID is present. */
function recordIdMapping(
  map: Map<string, string>,
  incomingId: string | undefined,
  targetId: string,
): void {
  if (incomingId) map.set(incomingId, targetId);
}

/**
 * Imports projects and returns pending scope links for post-import resolution.
 */
export async function importProjects(
  ctx: ImportContext,
  projects: NonNullable<DataExportPayload["projects"]>,
): Promise<PendingScopeLink[]> {
  const existingProjects = await ctx.tx
    .select()
    .from(project)
    .where(eq(project.userId, ctx.userId));
  const byName = new Map(existingProjects.map((p) => [p.name, p]));
  const usedNames = new Set(existingProjects.map((p) => p.name));
  const pending: PendingScopeLink[] = [];

  for (const incoming of projects) {
    const existing = byName.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      if (incoming.id) ctx.maps.projectIdMap.set(incoming.id, existing.id);
      ctx.counts.projects.skipped += 1;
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
    const baseVals = {
      description: incoming.description ?? null,
      globalPrompt: incoming.globalPrompt ?? null,
      tools: incoming.tools ?? null,
      skillMode: incoming.skillMode ?? "dynamic",
      promptMode: incoming.promptMode ?? "all",
      memoryEnabled: incoming.memoryEnabled ?? true,
      autoSaveMemory: incoming.autoSaveMemory ?? true,
      knowledgebaseId: kbId,
    };
    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const row =
      isOverwrite && existing
        ? (
            await ctx.tx
              .update(project)
              .set({ ...baseVals, updatedAt: new Date() })
              .where(eq(project.id, existing.id))
              .returning()
          )[0]
        : await (async () => {
            const name = usedNames.has(incoming.name)
              ? resolveConflictName(incoming.name, usedNames, "label")
              : incoming.name;
            usedNames.add(name);
            const [created] = await ctx.tx
              .insert(project)
              .values({ userId: ctx.userId, name, ...baseVals })
              .returning();
            byName.set(name, created);
            return created;
          })();

    recordIdMapping(ctx.maps.projectIdMap, incoming.id, row.id);
    ctx.owned.projectIds.add(row.id);
    pending.push({
      id: row.id,
      isOverwrite,
      skillIds: incoming.skillIds,
      promptIds: incoming.promptIds,
      subagentIds: incoming.subagentIds,
    });
    ctx.counts.projects[isOverwrite ? "updated" : "created"] += 1;
  }
  return pending;
}

/**
 * Imports agents, remapping model references and recording ID mappings.
 */
export async function importAgents(
  ctx: ImportContext,
  agents: NonNullable<DataExportPayload["agents"]>,
): Promise<PendingScopeLink[]> {
  const existingAgents = await ctx.tx
    .select()
    .from(agent)
    .where(eq(agent.userId, ctx.userId));
  const byName = new Map(existingAgents.map((a) => [a.name, a]));
  const usedNames = new Set(existingAgents.map((a) => a.name));
  const pending: PendingScopeLink[] = [];

  for (const incoming of agents) {
    const existing = byName.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      if (incoming.id) ctx.maps.agentIdMap.set(incoming.id, existing.id);
      ctx.counts.agents.skipped += 1;
      continue;
    }
    const kbIds = (incoming.knowledgebaseIds ?? []).filter((id) => {
      if (ctx.owned.kbIds.has(id)) return true;
      ctx.strippedKbRefs += 1;
      return false;
    });
    const resolvedModelId = resolveModelRef(
      incoming.modelRef,
      ctx.maps.modelKeyToId,
      ctx.warnings,
      `agent "${incoming.name}" model`,
    );
    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const baseVals = {
      description: incoming.description ?? null,
      prompt: incoming.prompt ?? null,
      subagentPrompt: incoming.subagentPrompt ?? null,
      modelId:
        resolvedModelId === undefined
          ? isOverwrite
            ? (existing?.modelId ?? null)
            : null
          : resolvedModelId,
      reasoningEffort: incoming.reasoningEffort ?? null,
      knowledgebaseIds: kbIds,
      tools: incoming.tools ?? null,
      skillMode: incoming.skillMode ?? "dynamic",
      promptMode: incoming.promptMode ?? "all",
      guardrails: incoming.guardrails ?? DEFAULT_AGENT_GUARDRAILS,
    };
    const row =
      isOverwrite && existing
        ? (
            await ctx.tx
              .update(agent)
              .set({ ...baseVals, updatedAt: new Date() })
              .where(eq(agent.id, existing.id))
              .returning()
          )[0]
        : await (async () => {
            const name = usedNames.has(incoming.name)
              ? resolveConflictName(incoming.name, usedNames, "label")
              : incoming.name;
            usedNames.add(name);
            const [created] = await ctx.tx
              .insert(agent)
              .values({ userId: ctx.userId, name, ...baseVals })
              .returning();
            byName.set(name, created);
            return created;
          })();

    recordIdMapping(ctx.maps.agentIdMap, incoming.id, row.id);
    ctx.owned.agentIds.add(row.id);
    pending.push({
      id: row.id,
      isOverwrite,
      skillIds: incoming.skillIds,
      promptIds: incoming.promptIds,
      subagentIds: incoming.subagentIds,
    });
    ctx.counts.agents[isOverwrite ? "updated" : "created"] += 1;
  }
  return pending;
}

/**
 * Imports skills and records old-to-new ID mappings.
 */
export async function importSkills(
  ctx: ImportContext,
  skills: NonNullable<DataExportPayload["skills"]>,
): Promise<PendingReverseScopeLink[]> {
  const existingSkills = await ctx.tx
    .select()
    .from(skill)
    .where(eq(skill.userId, ctx.userId));
  const bySlug = new Map(existingSkills.map((s) => [s.name, s]));
  const usedSlugs = new Set(existingSkills.map((s) => s.name));
  const pending: PendingReverseScopeLink[] = [];

  for (const incoming of skills) {
    assertSkillBodyWithinBudget(incoming.content);
    const files = incoming.files ?? [];
    assertSkillBundleWithinBudget(files);

    const existing = bySlug.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      if (incoming.id) ctx.maps.skillIdMap.set(incoming.id, existing.id);
      ctx.counts.skills.skipped += 1;
      continue;
    }
    const baseVals = {
      displayName: incoming.displayName,
      description: incoming.description,
      content: incoming.content,
      files,
      enabled: incoming.enabled ?? true,
    };
    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const row =
      isOverwrite && existing
        ? (
            await ctx.tx
              .update(skill)
              .set({ ...baseVals, updatedAt: new Date() })
              .where(eq(skill.id, existing.id))
              .returning()
          )[0]
        : await (async () => {
            const slug = usedSlugs.has(incoming.name)
              ? resolveConflictName(incoming.name, usedSlugs, "slug", 64)
              : incoming.name;
            usedSlugs.add(slug);
            const [created] = await ctx.tx
              .insert(skill)
              .values({ userId: ctx.userId, name: slug, ...baseVals })
              .returning();
            bySlug.set(slug, created);
            return created;
          })();

    recordIdMapping(ctx.maps.skillIdMap, incoming.id, row.id);
    ctx.owned.skillIds.add(row.id);
    pending.push({
      id: row.id,
      isOverwrite,
      projectIds: incoming.projectIds,
      agentIds: incoming.agentIds,
    });
    ctx.counts.skills[isOverwrite ? "updated" : "created"] += 1;
  }
  return pending;
}

/**
 * Imports prompt templates and records old-to-new ID mappings.
 */
export async function importPrompts(
  ctx: ImportContext,
  prompts: NonNullable<DataExportPayload["prompts"]>,
): Promise<PendingReverseScopeLink[]> {
  const existingPrompts = await ctx.tx
    .select()
    .from(prompt)
    .where(eq(prompt.userId, ctx.userId));
  const byShortcut = new Map(existingPrompts.map((p) => [p.shortcut, p]));
  const usedShortcuts = new Set(existingPrompts.map((p) => p.shortcut));
  const pending: PendingReverseScopeLink[] = [];

  for (const incoming of prompts) {
    const existing = byShortcut.get(incoming.shortcut);
    if (existing && ctx.strategy === "skip") {
      if (incoming.id) ctx.maps.promptIdMap.set(incoming.id, existing.id);
      ctx.counts.prompts.skipped += 1;
      continue;
    }
    const isOverwrite = Boolean(existing && ctx.strategy === "overwrite");
    const row =
      isOverwrite && existing
        ? (
            await ctx.tx
              .update(prompt)
              .set({
                title: incoming.title,
                content: incoming.content,
                updatedAt: new Date(),
              })
              .where(eq(prompt.id, existing.id))
              .returning()
          )[0]
        : await (async () => {
            const shortcut = usedShortcuts.has(incoming.shortcut)
              ? resolveConflictName(
                  incoming.shortcut,
                  usedShortcuts,
                  "slug",
                  50,
                )
              : incoming.shortcut;
            usedShortcuts.add(shortcut);
            const [created] = await ctx.tx
              .insert(prompt)
              .values({
                userId: ctx.userId,
                title: incoming.title,
                shortcut,
                content: incoming.content,
              })
              .returning();
            byShortcut.set(shortcut, created);
            return created;
          })();

    recordIdMapping(ctx.maps.promptIdMap, incoming.id, row.id);
    ctx.owned.promptIds.add(row.id);
    pending.push({
      id: row.id,
      isOverwrite,
      projectIds: incoming.projectIds,
      agentIds: incoming.agentIds,
    });
    ctx.counts.prompts[isOverwrite ? "updated" : "created"] += 1;
  }
  return pending;
}

/**
 * Imports user memories according to the active conflict strategy.
 */
export async function importMemories(
  ctx: ImportContext,
  memories: NonNullable<DataExportPayload["memories"]>,
): Promise<void> {
  const existingMemories = await ctx.tx
    .select()
    .from(userMemory)
    .where(eq(userMemory.userId, ctx.userId));
  const memoryKey = (projId: string | null, content: string) =>
    `${projId ?? "__GLOBAL__"}::${content.trim().toLowerCase()}`;
  const byKey = new Map(
    existingMemories.map((m) => [memoryKey(m.projectId, m.content), m]),
  );

  for (const incoming of memories) {
    const projId = incoming.projectId
      ? (ctx.maps.projectIdMap.get(incoming.projectId) ??
        (ctx.owned.projectIds.has(incoming.projectId)
          ? incoming.projectId
          : null))
      : null;
    const key = memoryKey(projId, incoming.content);
    const existing = byKey.get(key);
    if (existing) {
      if (ctx.strategy === "overwrite") {
        await ctx.tx
          .update(userMemory)
          .set({ content: incoming.content.trim(), updatedAt: new Date() })
          .where(eq(userMemory.id, existing.id));
        ctx.counts.memories.updated += 1;
      } else {
        ctx.counts.memories.skipped += 1;
      }
      continue;
    }
    const [created] = await ctx.tx
      .insert(userMemory)
      .values({
        userId: ctx.userId,
        projectId: projId,
        content: incoming.content.trim(),
      })
      .returning();
    byKey.set(key, created);
    ctx.counts.memories.created += 1;
  }
}

/**
 * Imports MCP server configurations and records old-to-new ID mappings.
 */
export async function importMcpServers(
  ctx: ImportContext,
  servers: NonNullable<DataExportPayload["mcpServers"]>,
): Promise<void> {
  const existingServers = await ctx.tx
    .select()
    .from(mcpServer)
    .where(eq(mcpServer.userId, ctx.userId));
  const byName = new Map(existingServers.map((s) => [s.name, s]));
  const usedNames = new Set(existingServers.map((s) => s.name));

  for (const incoming of servers) {
    const existing = byName.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      recordIdMapping(ctx.maps.mcpServerIdMap, incoming.id, existing.id);
      ctx.owned.mcpServerIds.add(existing.id);
      ctx.counts.mcpServers.skipped += 1;
      continue;
    }
    const baseVals = {
      url: incoming.url,
      authType: incoming.authType ?? "none",
      oauthClientId: incoming.oauthClientId ?? null,
      oauthScope: incoming.oauthScope ?? null,
      enabled: incoming.enabled ?? true,
      alwaysOn: incoming.alwaysOn ?? false,
      isPublic: incoming.isPublic ?? false,
      autoApprovedTools: incoming.autoApprovedTools ?? [],
      blockedTools: incoming.blockedTools ?? [],
    };
    if (existing && ctx.strategy === "overwrite") {
      await ctx.tx
        .update(mcpServer)
        .set({
          ...baseVals,
          headers: existing.headers,
          oauthClientSecret: existing.oauthClientSecret,
          updatedAt: new Date(),
        })
        .where(eq(mcpServer.id, existing.id));
      recordIdMapping(ctx.maps.mcpServerIdMap, incoming.id, existing.id);
      ctx.owned.mcpServerIds.add(existing.id);
      ctx.counts.mcpServers.updated += 1;
    } else {
      const name = usedNames.has(incoming.name)
        ? resolveConflictName(incoming.name, usedNames, "label")
        : incoming.name;
      usedNames.add(name);
      const [created] = await ctx.tx
        .insert(mcpServer)
        .values({ userId: ctx.userId, name, ...baseVals })
        .returning();
      byName.set(name, created);
      recordIdMapping(ctx.maps.mcpServerIdMap, incoming.id, created.id);
      ctx.owned.mcpServerIds.add(created.id);
      ctx.counts.mcpServers.created += 1;
    }
  }
}

/**
 * Imports UI templates and records old-to-new ID mappings.
 */
export async function importUiTemplates(
  ctx: ImportContext,
  templates: NonNullable<DataExportPayload["uiTemplates"]>,
): Promise<void> {
  const existingTemplates = await ctx.tx
    .select()
    .from(uiTemplate)
    .where(eq(uiTemplate.userId, ctx.userId));
  const byName = new Map(existingTemplates.map((t) => [t.name, t]));
  const usedNames = new Set(existingTemplates.map((t) => t.name));

  for (const incoming of templates) {
    const existing = byName.get(incoming.name);
    if (existing && ctx.strategy === "skip") {
      ctx.counts.uiTemplates.skipped += 1;
      continue;
    }
    const baseVals = {
      description: incoming.description,
      spec: incoming.spec,
      defaultState: incoming.defaultState
        ? scrubDefaultStateValues(incoming.defaultState)
        : {},
      enabled: incoming.enabled ?? true,
    };
    if (existing && ctx.strategy === "overwrite") {
      await ctx.tx
        .update(uiTemplate)
        .set({ ...baseVals, updatedAt: new Date() })
        .where(eq(uiTemplate.id, existing.id));
      ctx.counts.uiTemplates.updated += 1;
    } else {
      const name = usedNames.has(incoming.name)
        ? resolveConflictName(
            incoming.name,
            usedNames,
            "slug",
            UI_TEMPLATE_NAME_MAX_LENGTH,
          )
        : incoming.name;
      usedNames.add(name);
      const [created] = await ctx.tx
        .insert(uiTemplate)
        .values({ userId: ctx.userId, name, ...baseVals })
        .returning();
      byName.set(name, created);
      ctx.counts.uiTemplates.created += 1;
    }
  }
}
