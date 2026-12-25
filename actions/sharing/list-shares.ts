"use server";

import { asc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import { requireAccess } from "@/lib/permissions/require-access";
import { ok } from "@/lib/result/ok";
import { shareTargetSchema } from "@/schemas/sharing/share";
import type { ShareGrantee } from "@/types/actions/sharing/share-grantee";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { ShareTargetInput } from "@/types/schemas/sharing/share";

/**
 * Lists everyone a resource is shared with. Owner only.
 *
 * @param input - Resource kind and id.
 * @returns Grantees with name, email and role, ordered by email.
 * @see addShare to grant access.
 */
export const listShares = defineAction(
  async (
    input: ShareTargetInput,
  ): Promise<Result<ShareGrantee[], CommonError>> => {
    const session = await requireSession();
    const { kind, id } = shareTargetSchema.parse(input);

    const access = await requireAccess(session.user.id, kind, id, "share");
    if (!access.ok) return access;

    const { shareTable } = SHARE_REGISTRY[kind];
    const grantees = await db
      .select({
        granteeId: shareTable.granteeId,
        name: user.name,
        email: user.email,
        role: shareTable.role,
      })
      .from(shareTable)
      .innerJoin(user, eq(user.id, shareTable.granteeId))
      .where(eq(shareTable.resourceId, id))
      .orderBy(asc(user.email));

    return ok(grantees);
  },
);
