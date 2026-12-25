import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import type { ResourceAccess } from "@/types/sharing/resource-access";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * Resolves a user's access to one resource in a single query: the entity left-joined
 * to the user's grant row. The owner is `entity.userId`; a grant is the stored role.
 *
 * @returns Access, or `null` when the resource is missing or the user has no grant
 *   (callers must not distinguish the two, to avoid leaking existence).
 */
export async function getAccess(
  userId: string,
  kind: ResourceKind,
  id: string,
): Promise<ResourceAccess | null> {
  const { table, shareTable } = SHARE_REGISTRY[kind];
  const [row] = await db
    .select({ ownerId: table.userId, role: shareTable.role })
    .from(table)
    .leftJoin(
      shareTable,
      and(
        eq(shareTable.resourceId, table.id),
        eq(shareTable.granteeId, userId),
      ),
    )
    .where(eq(table.id, id))
    .limit(1);

  if (!row) return null;
  const ownerId = row.ownerId as string;
  if (ownerId === userId) return { role: "owner", ownerId };
  if (!row.role) return null;
  return { role: row.role, ownerId };
}
