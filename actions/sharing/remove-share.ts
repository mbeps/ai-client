"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { removeShareSchema } from "@/schemas/sharing/share";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { RemoveShareInput } from "@/types/schemas/sharing/share";

const log = getLogger(["app", "sharing"]);

/**
 * Revokes a grant. The owner may revoke anyone; a grantee may remove only their own
 * grant ("Leave share"). Allowed when storage is full so a user at quota can still leave.
 *
 * @param input - Resource kind and id, and the grantee to remove.
 * @returns `null` on success, or `NOT_FOUND` when no such grant exists.
 */
export const removeShare = defineAction(
  async (input: RemoveShareInput): Promise<Result<null, CommonError>> => {
    const session = await requireSession();
    const { kind, id, granteeId } = removeShareSchema.parse(input);

    if (granteeId !== session.user.id) {
      const access = await requireAccess(session.user.id, kind, id, "share");
      if (!access.ok) return access;
    }

    const { shareTable } = SHARE_REGISTRY[kind];
    const removed = await db
      .delete(shareTable)
      .where(
        and(eq(shareTable.resourceId, id), eq(shareTable.granteeId, granteeId)),
      )
      .returning({ id: shareTable.id });
    if (removed.length === 0) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    log.info(
      "Share removed (kind: {kind}, id: {id}, grantee: {granteeId}, by: {actorId})",
      {
        kind,
        id,
        granteeId,
        actorId: session.user.id,
      },
    );
    return ok(null);
  },
  { allowWhenStorageFull: true },
);
