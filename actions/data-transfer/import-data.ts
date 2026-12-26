"use server";

import { eq } from "drizzle-orm";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { mcpServer } from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { validateTargetSubagentIds } from "@/lib/agents/validate-subagent-links";
import { requireSession } from "@/lib/auth/require-session";
import {
  importAgents,
  importMcpServers,
  importMemories,
  importProjects,
  importPrompts,
  importSettings,
  importSkills,
  importUiTemplates,
} from "@/lib/data-transfer/import-entities";
import {
  applyCrossEntityLinks,
  importChats,
  importWorkflows,
} from "@/lib/data-transfer/import-graphs";
import {
  createEmptyImportCounts,
  importProvidersAndModels,
} from "@/lib/data-transfer/import-helpers";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import {
  DATA_TRANSFER_SECTIONS,
  importDataInputSchema,
  MAX_IMPORT_FILE_BYTES,
} from "@/schemas/data-transfer/data-transfer";
import { SkillBundleBudgetError } from "@/schemas/skill/skill-file";
import type { DbTransaction } from "@/types/db/db-transaction";
import type { CommonError } from "@/types/error/common-error";
import type { ImportContext } from "@/types/lib/data-transfer/import-entities";
import type { Result } from "@/types/result";
import type {
  DataExportPayload,
  DataTransferSection,
  ImportDataInput,
  ImportDataSummary,
} from "@/types/schemas/data-transfer/data-transfer";

/**
 * Sentinel error thrown at the end of a dry-run import to trigger transaction rollback.
 */
class DryRunSentinel extends Error {
  constructor() {
    super("DRY_RUN_ROLLBACK");
  }
}

/**
 * Error thrown when an imported agent references an invalid or inaccessible subagent ID.
 */
class InvalidSubagentLinkError extends Error {}

/**
 * Checks provider and MCP server URLs in the selected import sections against SSRF rules.
 * Returns the first blocked entry, or undefined if all URLs are allowed.
 */
async function checkBlockedUrls(
  selected: Set<DataTransferSection>,
  payload: DataExportPayload,
): Promise<{ label: string; url: string } | undefined> {
  const urlsToCheck: { label: string; url: string }[] = [];
  if (selected.has("providers") && payload.providers) {
    for (const p of payload.providers) {
      urlsToCheck.push({ label: `Provider "${p.name}"`, url: p.baseUrl });
    }
  }
  if (selected.has("mcpServers") && payload.mcpServers) {
    for (const s of payload.mcpServers) {
      urlsToCheck.push({ label: `MCP server "${s.name}"`, url: s.url });
    }
  }
  const results = await Promise.all(
    urlsToCheck.map(async (entry) => ({
      ...entry,
      blocked: await isBlockedUrl(entry.url),
    })),
  );
  return results.find((r) => r.blocked);
}

/**
 * Loads existing user models indexed by `${providerName}::${modelId}` for import reference resolution.
 */
async function loadExistingModelKeyToId(
  tx: DbTransaction,
  userId: string,
): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      id: aiModel.id,
      modelId: aiModel.modelId,
      providerName: aiProvider.name,
    })
    .from(aiModel)
    .innerJoin(aiProvider, eq(aiModel.providerId, aiProvider.id))
    .where(eq(aiModel.userId, userId));
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(`${row.providerName}::${row.modelId}`, row.id);
  }
  return map;
}

/**
 * Loads ID sets for all user-owned entities referenced during cross-entity import linking.
 */
async function loadOwnedEntitySets(tx: DbTransaction, userId: string) {
  const [kbs, projects, agents, skills, prompts, mcpServers] =
    await Promise.all([
      tx
        .select({ id: knowledgebase.id })
        .from(knowledgebase)
        .where(eq(knowledgebase.userId, userId)),
      tx
        .select({ id: project.id })
        .from(project)
        .where(eq(project.userId, userId)),
      tx.select({ id: agent.id }).from(agent).where(eq(agent.userId, userId)),
      tx.select({ id: skill.id }).from(skill).where(eq(skill.userId, userId)),
      tx
        .select({ id: prompt.id })
        .from(prompt)
        .where(eq(prompt.userId, userId)),
      tx
        .select({ id: mcpServer.id })
        .from(mcpServer)
        .where(eq(mcpServer.userId, userId)),
    ]);
  return {
    kbIds: new Set(kbs.map((r) => r.id)),
    projectIds: new Set(projects.map((r) => r.id)),
    agentIds: new Set(agents.map((r) => r.id)),
    skillIds: new Set(skills.map((r) => r.id)),
    promptIds: new Set(prompts.map((r) => r.id)),
    mcpServerIds: new Set(mcpServers.map((r) => r.id)),
  };
}

/**
 * Imports workspace data from a unified v1 JSON payload inside a single DB transaction.
 * Supports `skip`, `overwrite`, and `duplicate` conflict strategies and an exact
 * transaction-rolled-back `dryRun` preview mode.
 */
export const importData = defineAction(
  async (
    input: ImportDataInput,
  ): Promise<Result<ImportDataSummary, CommonError>> => {
    const session = await requireSession();
    const userId = session.user.id;
    const { allowed, retryAfterSeconds } = checkRateLimit(
      `import:${userId}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }
    if (
      Buffer.byteLength(JSON.stringify(input), "utf8") > MAX_IMPORT_FILE_BYTES
    ) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Import payload exceeds the maximum allowed size",
      });
    }
    const parsed = importDataInputSchema.parse(input);
    const { payload, conflictStrategy } = parsed;
    const dryRun = Boolean(parsed.dryRun);

    const selected = new Set(
      parsed.sections && parsed.sections.length > 0
        ? parsed.sections
        : DATA_TRANSFER_SECTIONS.filter((s) => payload[s] !== undefined),
    );

    const blocked = await checkBlockedUrls(selected, payload);
    if (blocked) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: `${blocked.label} URL "${blocked.url}" is blocked by SSRF protection`,
      });
    }

    const counts = createEmptyImportCounts();
    const warnings: string[] = [];
    const orphanedAttachmentKeys: string[] = [];

    try {
      await db.transaction(async (tx) => {
        const [owned, existingModelKeyToId] = await Promise.all([
          loadOwnedEntitySets(tx, userId),
          loadExistingModelKeyToId(tx, userId),
        ]);
        const ctx: ImportContext = {
          tx,
          userId,
          strategy: conflictStrategy,
          counts,
          warnings,
          owned,
          strippedKbRefs: 0,
          orphanedAttachmentKeys,
          maps: {
            projectIdMap: new Map(),
            agentIdMap: new Map(),
            skillIdMap: new Map(),
            promptIdMap: new Map(),
            chatIdMap: new Map(),
            mcpServerIdMap: new Map(),
            modelKeyToId: existingModelKeyToId,
          },
        };

        if (selected.has("providers") && payload.providers) {
          ctx.maps.modelKeyToId = await importProvidersAndModels(
            tx,
            userId,
            payload.providers,
            conflictStrategy,
            counts.providers,
            warnings,
          );
        }
        if (selected.has("settings") && payload.settings) {
          await importSettings(ctx, payload.settings);
        }

        const pendingProjects =
          selected.has("projects") && payload.projects
            ? await importProjects(ctx, payload.projects)
            : [];
        const pendingAgents =
          selected.has("agents") && payload.agents
            ? await importAgents(ctx, payload.agents)
            : [];
        const pendingSkills =
          selected.has("skills") && payload.skills
            ? await importSkills(ctx, payload.skills)
            : [];
        const pendingPrompts =
          selected.has("prompts") && payload.prompts
            ? await importPrompts(ctx, payload.prompts)
            : [];

        if (selected.has("memories") && payload.memories) {
          await importMemories(ctx, payload.memories);
        }
        if (selected.has("mcpServers") && payload.mcpServers) {
          await importMcpServers(ctx, payload.mcpServers);
        }
        if (selected.has("uiTemplates") && payload.uiTemplates) {
          await importUiTemplates(ctx, payload.uiTemplates);
        }
        const pendingWorkflowSubagentChecks =
          selected.has("workflows") && payload.workflows
            ? await importWorkflows(ctx, payload.workflows, selected)
            : [];
        const pendingForkRefs =
          selected.has("chats") && payload.chats
            ? await importChats(ctx, payload.chats)
            : [];

        await applyCrossEntityLinks(ctx, selected, {
          projects: pendingProjects,
          agents: pendingAgents,
          skills: pendingSkills,
          prompts: pendingPrompts,
          forkRefs: pendingForkRefs,
        });

        // Validate workflow subagent links AFTER applyCrossEntityLinks persists agent.subagentIds
        // so newly imported Orchestrator Agents cannot bypass the 2-layer depth cap.
        for (const check of pendingWorkflowSubagentChecks) {
          const linkCheck = await validateTargetSubagentIds(
            userId,
            check.subagentIds,
            undefined,
            tx,
          );
          if (!linkCheck.ok) {
            throw new InvalidSubagentLinkError(
              `Workflow "${check.name}": ${linkCheck.error.message}`,
            );
          }
        }

        if (ctx.strippedKbRefs > 0) {
          warnings.push(
            `Removed ${ctx.strippedKbRefs} unowned knowledge base reference(s).`,
          );
        }
        if (dryRun) throw new DryRunSentinel();
      });
    } catch (err) {
      if (
        err instanceof SkillBundleBudgetError ||
        err instanceof InvalidSubagentLinkError
      ) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: err.message,
        });
      }
      if (!(err instanceof DryRunSentinel)) {
        throw err;
      }
    }

    if (!dryRun && orphanedAttachmentKeys.length > 0) {
      await sweepOrphanedAttachmentKeys(orphanedAttachmentKeys);
    }

    return ok({ dryRun, counts, warnings });
  },
);
