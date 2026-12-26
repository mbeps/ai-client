import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { ResourceEntityMap, SharedRow } from "@/types/sharing/shared-row";

/**
 * Lists resources of one kind that other users have shared with `userId`,
 * each paired with the caller's role and the owner's display name.
 */
export async function listSharedRows<K extends ResourceKind>(
  kind: K,
  userId: string,
): Promise<SharedRow<ResourceEntityMap[K]>[]> {
  const { table, shareTable } = SHARE_REGISTRY[kind];
  const rows = await db
    .select({ entity: table, role: shareTable.role, ownerName: user.name })
    .from(shareTable)
    .innerJoin(table, eq(table.id, shareTable.resourceId))
    .innerJoin(user, eq(user.id, table.userId))
    .where(eq(shareTable.granteeId, userId));

  return rows.map(({ entity, role, ownerName }) => {
    const row = entity as unknown as ResourceEntityMap[K];
    return { entity: row, access: { role, ownerId: row.userId, ownerName } };
  });
}
