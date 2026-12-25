"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { isBuiltInAgentId } from "@/config/built-in-agents";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { renameAgentSchema } from "@/schemas/agent/agent";
import type { AgentRow } from "@/types/agent/agent-row";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "agents"]);

/**
 * Renames a custom Agent after verifying update access.
 * Rejects attempts to rename read-only built-in system agents.
 *
 * @param id - UUID of the custom agent to rename.
 * @param name - New display name validated against `renameAgentSchema`.
 * @returns Result wrapping the updated `AgentRow`.
 */
export const renameAgent = defineAction(
  async (id: string, name: string): Promise<Result<AgentRow, CommonError>> => {
    // Authenticate first so anonymous callers cannot probe built-in IDs.
    const session = await requireSession();
    if (isBuiltInAgentId(id)) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Built-in agents cannot be modified",
      });
    }

    const idParsed = z.uuid().safeParse(id);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid entity ID format",
      });
    }

    const validatedName = renameAgentSchema.shape.name.parse(name);

    const access = await requireAccess(
      session.user.id,
      "agent",
      idParsed.data,
      "update",
    );
    if (!access.ok) return access;

    const [updated] = await db
      .update(agent)
      .set({ name: validatedName, updatedAt: new Date() })
      .where(eq(agent.id, idParsed.data))
      .returning();

    if (!updated) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info("Renamed entity (id: {id})", {
      id: idParsed.data,
      userId: session.user.id,
    });

    return ok(updated as AgentRow);
  },
);
