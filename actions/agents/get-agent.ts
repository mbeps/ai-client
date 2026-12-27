"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { AgentRow } from "@/types/agent/agent-row";
import type { Result } from "@/types/result";
import type { SharedAccess } from "@/types/sharing/shared-access";

/**
 * Fetches a single agent by ID if the current user has read access (owner or shared).
 * Returns `NOT_FOUND` for missing or inaccessible IDs so callers can avoid leaking existence.
 */
export const getAgent = defineAction(
  async (
    agentId: string,
  ): Promise<
    Result<
      AgentRow & { access?: SharedAccess },
      {
        code:
          | typeof ERROR_CODE.NOT_FOUND
          | typeof ERROR_CODE.FORBIDDEN
          | typeof ERROR_CODE.UNAUTHORIZED;
        message: string;
      }
    >
  > => {
    const session = await requireSession();
    const access = await requireAccess(
      session.user.id,
      "agent",
      agentId,
      "read",
    );
    if (!access.ok) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    const [row] = await db.select().from(agent).where(eq(agent.id, agentId));
    if (!row) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    const isOwner = row.userId === session.user.id;
    return ok({
      ...row,
      ...(isOwner
        ? {}
        : {
            access: {
              role: access.value.role,
              ownerId: row.userId,
              ownerName: "",
            },
          }),
    });
  },
);
