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
import { updateShareRoleSchema } from "@/schemas/sharing/share";
import type { ShareGrant } from "@/types/actions/sharing/share-grant";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { UpdateShareRoleInput } from "@/types/schemas/sharing/share";

const log = getLogger(["app", "sharing"]);

/**
 * Changes an existing grantee's role. Owner only.
 *
 * @param input - Resource kind and id, grantee id and new role.
 * @returns The updated grant, or `NOT_FOUND` when the grantee has no grant.
 */
export const updateShareRole = defineAction(
  async (
    input: UpdateShareRoleInput,
  ): Promise<Result<ShareGrant, CommonError>> => {
    const session = await requireSession();
    const { kind, id, granteeId, role } = updateShareRoleSchema.parse(input);

    const access = await requireAccess(session.user.id, kind, id, "share");
    if (!access.ok) return access;

    const { shareTable } = SHARE_REGISTRY[kind];
    const [updated] = await db
      .update(shareTable)
      .set({ role, updatedAt: new Date() })
      .where(
        and(eq(shareTable.resourceId, id), eq(shareTable.granteeId, granteeId)),
      )
      .returning({ granteeId: shareTable.granteeId, role: shareTable.role });
    if (!updated) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    log.info(
      "Share role changed (kind: {kind}, id: {id}, grantee: {granteeId}, role: {role})",
      {
        kind,
        id,
        granteeId,
        role,
      },
    );
    return ok(updated);
  },
);
