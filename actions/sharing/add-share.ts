"use server";

import { eq } from "drizzle-orm";
import { SHARE_RATE_LIMIT_PER_MINUTE } from "@/config/permissions";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import { requireAccess } from "@/lib/permissions/require-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { addShareSchema } from "@/schemas/sharing/share";
import type { ShareGrantee } from "@/types/actions/sharing/share-grantee";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { AddShareInput } from "@/types/schemas/sharing/share";

const log = getLogger(["app", "sharing"]);

/**
 * Grants another user a role on a resource by email. Owner only, rate-limited.
 * Re-adding an existing grantee changes their role. Unknown emails are rejected (no pending invites).
 *
 * @param input - Resource kind and id, grantee email and role.
 * @returns The stored grant with the grantee's name and email.
 * @see updateShareRole, removeShare
 */
export const addShare = defineAction(
  async (input: AddShareInput): Promise<Result<ShareGrantee, CommonError>> => {
    const session = await requireSession();
    const { kind, id, email, role } = addShareSchema.parse(input);

    const access = await requireAccess(session.user.id, kind, id, "share");
    if (!access.ok) return access;

    const { allowed, retryAfterSeconds } = checkRateLimit(
      `share:${session.user.id}`,
      SHARE_RATE_LIMIT_PER_MINUTE,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many share requests. Retry in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }

    const [grantee] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);
    if (!grantee) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "No User Found" });
    }
    if (grantee.id === session.user.id) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Cannot Share With Yourself",
      });
    }

    const { shareTable } = SHARE_REGISTRY[kind];
    await db
      .insert(shareTable)
      .values({ resourceId: id, granteeId: grantee.id, role })
      .onConflictDoUpdate({
        target: [shareTable.resourceId, shareTable.granteeId],
        set: { role, updatedAt: new Date() },
      });

    log.info(
      "Share granted (kind: {kind}, id: {id}, grantee: {granteeId}, role: {role})",
      {
        kind,
        id,
        granteeId: grantee.id,
        role,
      },
    );
    return ok({
      granteeId: grantee.id,
      name: grantee.name,
      email: grantee.email,
      role,
    });
  },
);
