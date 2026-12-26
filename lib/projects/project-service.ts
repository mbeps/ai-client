import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_ENABLED_TOOLS } from "@/config/tools";
import { db } from "@/drizzle/db";
import { project } from "@/drizzle/schemas/project-schema";
import {
  validateTargetSubagentIds,
  withSubagentLinkLock,
} from "@/lib/agents/validate-subagent-links";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { filterOwnedKbIds } from "@/lib/knowledgebase/filter-owned-kb-ids";
import { getLogger } from "@/lib/logger";
import { checkPermittedFields } from "@/lib/permissions/check-permitted-fields";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  createProjectSchema,
  updateProjectSchema,
} from "@/schemas/project/project";
import type { CommonError } from "@/types/error/common-error";
import type { SubagentLinkTx } from "@/types/lib/agents/validate-subagent-links";
import type { ProjectRow } from "@/types/project/project-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "services", "project"]);

const MAX_PROJECTS_PER_USER = 100;

/**
 * Converts an empty string knowledgebase ID to `null`, leaving other values unchanged.
 *
 * @param value - Incoming knowledgebase ID value
 * @returns Normalized nullable ID
 */
function normalizeKnowledgebaseId(
  value: string | null | undefined,
): string | null | undefined {
  return value === "" ? null : value;
}

/**
 * Builds the partial Drizzle update payload for updating a project record, deduplicating ID arrays.
 *
 * @param data - Validated project update fields
 * @returns Column update map with refreshed `updatedAt`
 */
function buildProjectUpdateValues(
  data: z.infer<typeof updateProjectSchema>,
): Record<string, unknown> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (data.name !== undefined) values.name = data.name;
  if (data.description !== undefined) values.description = data.description;
  if (data.globalPrompt !== undefined) values.globalPrompt = data.globalPrompt;
  if (data.tools !== undefined) values.tools = [...new Set(data.tools)];
  if (data.skillMode !== undefined) values.skillMode = data.skillMode;
  if (data.skillIds !== undefined)
    values.skillIds = [...new Set(data.skillIds)];
  if (data.promptMode !== undefined) values.promptMode = data.promptMode;
  if (data.promptIds !== undefined)
    values.promptIds = [...new Set(data.promptIds)];
  if (data.subagentIds !== undefined)
    values.subagentIds = [...new Set(data.subagentIds)];
  if (data.memoryEnabled !== undefined)
    values.memoryEnabled = data.memoryEnabled;
  if (data.autoSaveMemory !== undefined)
    values.autoSaveMemory = data.autoSaveMemory;
  if (data.knowledgebaseId !== undefined)
    values.knowledgebaseId =
      normalizeKnowledgebaseId(data.knowledgebaseId) ?? null;
  return values;
}

/**
 * Verifies that a non-empty knowledgebase ID exists and belongs to the given user.
 *
 * @param userId - Authenticated user ID
 * @param knowledgebaseId - Optional knowledgebase ID to verify
 * @returns Success result when absent or owned, or `NOT_FOUND` error
 */
async function verifyOwnedKnowledgebase(
  userId: string,
  knowledgebaseId: string | null | undefined,
): Promise<Result<true, CommonError>> {
  if (!knowledgebaseId) {
    return ok(true);
  }
  const owned = await filterOwnedKbIds(userId, [knowledgebaseId]);
  if (owned.length === 0) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Knowledge base not found",
    });
  }
  return ok(true);
}

/**
 * Creates a new project owned by `userId`, validating schema, KB ownership,
 * and subagent link invariants.
 *
 * @param userId - Authenticated owner user ID
 * @param data - Project configuration input
 * @returns Result wrapping the created `ProjectRow`
 */
export async function createProjectForUser(
  userId: string,
  data: z.input<typeof createProjectSchema>,
): Promise<Result<ProjectRow, CommonError>> {
  const parsed = createProjectSchema.safeParse(data);
  if (!parsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: parsed.error.issues[0].message,
      issues: formatZodErrorIssues(parsed.error),
    });
  }

  const validated = parsed.data;
  const normalizedKbId = normalizeKnowledgebaseId(validated.knowledgebaseId);
  const kbCheck = await verifyOwnedKnowledgebase(userId, normalizedKbId);
  if (!kbCheck.ok) {
    return kbCheck;
  }

  const [{ total }] = await db
    .select({ total: count() })
    .from(project)
    .where(eq(project.userId, userId));

  if (total >= MAX_PROJECTS_PER_USER) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: `Maximum of ${MAX_PROJECTS_PER_USER} projects per user reached`,
    });
  }

  const subagentIds = [...new Set(validated.subagentIds ?? [])];
  const tools = validated.tools
    ? [...new Set(validated.tools)]
    : [...DEFAULT_ENABLED_TOOLS];
  const skillIds = [...new Set(validated.skillIds)];
  const promptIds = [...new Set(validated.promptIds)];

  const insertProject = async (executor: SubagentLinkTx) => {
    const [inserted] = await executor
      .insert(project)
      .values({
        name: validated.name,
        description: validated.description ?? null,
        globalPrompt: validated.globalPrompt ?? null,
        tools,
        skillMode: validated.skillMode,
        skillIds,
        promptMode: validated.promptMode,
        promptIds,
        subagentIds,
        memoryEnabled: validated.memoryEnabled ?? true,
        autoSaveMemory: validated.autoSaveMemory ?? true,
        knowledgebaseId: normalizedKbId ?? null,
        userId,
      })
      .returning();
    return inserted;
  };

  let row: ProjectRow;
  if (subagentIds.length > 0) {
    const txResult = await withSubagentLinkLock(userId, async (tx) => {
      const linkCheck = await validateTargetSubagentIds(
        userId,
        subagentIds,
        undefined,
        tx,
      );
      if (!linkCheck.ok) {
        return linkCheck;
      }
      return ok(await insertProject(tx));
    });
    if (!txResult.ok) {
      return txResult;
    }
    row = txResult.value;
  } else {
    row = await insertProject(db);
  }

  log.info("Created Project (id: {id})", {
    id: row.id,
    projectId: row.id,
    name: row.name,
    userId,
  });

  return ok(row);
}

/**
 * Updates an existing project owned by `userId` with partial fields.
 *
 * @param userId - Authenticated owner user ID
 * @param id - Project UUID
 * @param data - Partial update payload
 * @returns Result wrapping the updated `ProjectRow`
 */
export async function updateProjectForUser(
  userId: string,
  id: string,
  data: z.input<typeof updateProjectSchema>,
): Promise<Result<ProjectRow, CommonError>> {
  const idParsed = z.uuid().safeParse(id);
  if (!idParsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid entity ID format",
    });
  }
  const validatedId = idParsed.data;

  const dataParsed = updateProjectSchema.safeParse(data);
  if (!dataParsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: dataParsed.error.issues[0].message,
      issues: formatZodErrorIssues(dataParsed.error),
    });
  }
  const validatedData = dataParsed.data;

  const access = await requireAccess(userId, "project", validatedId, "update");
  if (!access.ok) {
    return access;
  }

  const fieldsCheck = checkPermittedFields(
    "project",
    access.value.role,
    validatedData,
  );
  if (!fieldsCheck.ok) {
    return fieldsCheck;
  }

  const kbCheck = await verifyOwnedKnowledgebase(
    userId,
    normalizeKnowledgebaseId(validatedData.knowledgebaseId),
  );
  if (!kbCheck.ok) {
    return kbCheck;
  }

  const persistUpdate = async (executor: SubagentLinkTx) => {
    const [updated] = await executor
      .update(project)
      .set(buildProjectUpdateValues(validatedData))
      .where(eq(project.id, validatedId))
      .returning();
    return updated;
  };

  let row: ProjectRow | undefined;
  if (validatedData.subagentIds && validatedData.subagentIds.length > 0) {
    const subagentIds = [...new Set(validatedData.subagentIds)];
    const txResult = await withSubagentLinkLock(userId, async (tx) => {
      const linkCheck = await validateTargetSubagentIds(
        userId,
        subagentIds,
        undefined,
        tx,
      );
      if (!linkCheck.ok) {
        return linkCheck;
      }
      return ok(await persistUpdate(tx));
    });
    if (!txResult.ok) {
      return txResult;
    }
    row = txResult.value;
  } else {
    row = await persistUpdate(db);
  }

  if (!row) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Not Found",
    });
  }

  log.info("Updated entity (id: {id})", {
    id: validatedId,
    userId,
  });

  return ok(row);
}
