import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  createPromptSchema,
  updatePromptSchema,
} from "@/schemas/prompt/prompt";
import type { CommonError } from "@/types/error/common-error";
import type { PromptRow } from "@/types/prompt/prompt-row";
import type { Result } from "@/types/result";

const MAX_PROMPTS_PER_USER = 200;

async function verifyOwnedScopeIds(
  userId: string,
  projectIds: string[] | undefined,
  agentIds: string[] | undefined,
): Promise<Result<true, CommonError>> {
  const uniqueProjectIds = projectIds?.length ? [...new Set(projectIds)] : [];
  const uniqueAgentIds = agentIds?.length ? [...new Set(agentIds)] : [];

  const [ownedProjects, ownedAgents] = await Promise.all([
    uniqueProjectIds.length > 0
      ? db
          .select({ id: project.id })
          .from(project)
          .where(whereOwner(project, uniqueProjectIds, userId))
      : null,
    uniqueAgentIds.length > 0
      ? db
          .select({ id: agent.id })
          .from(agent)
          .where(whereOwner(agent, uniqueAgentIds, userId))
      : null,
  ]);

  if (ownedProjects && ownedProjects.length !== uniqueProjectIds.length) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "One or more projects not found",
    });
  }

  if (ownedAgents && ownedAgents.length !== uniqueAgentIds.length) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "One or more agents not found",
    });
  }

  return ok(true);
}

/**
 * Creates a reusable prompt shortcut owned by `userId`.
 *
 * @param userId - Authenticated owner user ID
 * @param data - Prompt input validated against `createPromptSchema`
 * @returns Result wrapping the created `PromptRow`
 */
export async function createPromptForUser(
  userId: string,
  data: z.input<typeof createPromptSchema>,
): Promise<Result<PromptRow, CommonError>> {
  const parsed = createPromptSchema.safeParse(data);
  if (!parsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: parsed.error.issues[0].message,
      issues: formatZodErrorIssues(parsed.error),
    });
  }

  const validated = parsed.data;
  const projectIds = [...new Set(validated.projectIds)];
  const agentIds = [...new Set(validated.agentIds ?? validated.assistantIds)];
  const scopeCheck = await verifyOwnedScopeIds(userId, projectIds, agentIds);
  if (!scopeCheck.ok) {
    return scopeCheck;
  }

  const [{ total }] = await db
    .select({ total: count() })
    .from(prompt)
    .where(eq(prompt.userId, userId));

  if (total >= MAX_PROMPTS_PER_USER) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: `Maximum of ${MAX_PROMPTS_PER_USER} prompts per user reached`,
    });
  }

  const [row] = await db
    .insert(prompt)
    .values({
      title: validated.title,
      shortcut: validated.shortcut,
      content: validated.content,
      projectIds,
      agentIds,
      userId,
    })
    .returning();

  return ok(row);
}

/**
 * Updates an existing prompt shortcut owned by `userId`.
 *
 * @param userId - Authenticated owner user ID
 * @param id - Prompt UUID
 * @param data - Partial update payload
 * @returns Result wrapping the updated `PromptRow`
 */
export async function updatePromptForUser(
  userId: string,
  id: string,
  data: z.input<typeof updatePromptSchema>,
): Promise<Result<PromptRow, CommonError>> {
  const idParsed = z.uuid().safeParse(id);
  if (!idParsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid entity ID format",
    });
  }
  const validatedId = idParsed.data;

  const dataParsed = updatePromptSchema.safeParse(data);
  if (!dataParsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: dataParsed.error.issues[0].message,
      issues: formatZodErrorIssues(dataParsed.error),
    });
  }
  const validatedData = dataParsed.data;

  const rawAgentIds = validatedData.agentIds ?? validatedData.assistantIds;
  const projectIds = validatedData.projectIds
    ? [...new Set(validatedData.projectIds)]
    : undefined;
  const agentIds = rawAgentIds ? [...new Set(rawAgentIds)] : undefined;
  const scopeCheck = await verifyOwnedScopeIds(userId, projectIds, agentIds);
  if (!scopeCheck.ok) {
    return scopeCheck;
  }

  const updateValues: Record<string, unknown> = { updatedAt: new Date() };
  if (validatedData.title !== undefined)
    updateValues.title = validatedData.title;
  if (validatedData.shortcut !== undefined)
    updateValues.shortcut = validatedData.shortcut;
  if (validatedData.content !== undefined)
    updateValues.content = validatedData.content;
  if (projectIds !== undefined) updateValues.projectIds = projectIds;
  if (agentIds !== undefined) updateValues.agentIds = agentIds;

  const [row] = await db
    .update(prompt)
    .set(updateValues)
    .where(whereOwner(prompt, validatedId, userId))
    .returning();

  if (!row) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Not Found",
    });
  }

  return ok(row);
}
