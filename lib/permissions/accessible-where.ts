import { and, eq, exists, inArray, type SQL, sql } from "drizzle-orm";
import { POLICY, ROLE_RANK, ROLES } from "@/config/permissions";
import { db } from "@/drizzle/db";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";
import type { Action } from "@/types/sharing/action";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * WHERE fragment matching rows the user owns or holds a grant on that permits `action`.
 * Always returns a condition (never `undefined`, which Drizzle would treat as "no filter").
 * Owner-only actions compile to the plain ownership check.
 */
export function accessibleWhere(
  kind: ResourceKind,
  userId: string,
  action: Action,
): SQL {
  const { table, shareTable } = SHARE_REGISTRY[kind];
  const owned = eq(table.userId, userId);
  const minRank = ROLE_RANK[POLICY[kind][action]];
  const grantRoles = ROLES.filter((role) => ROLE_RANK[role] >= minRank);
  if (grantRoles.length === 0) return owned;

  const granted = exists(
    db
      .select({ one: sql`1` })
      .from(shareTable)
      .where(
        and(
          eq(shareTable.resourceId, table.id),
          eq(shareTable.granteeId, userId),
          inArray(shareTable.role, grantRoles),
        ),
      ),
  );
  return sql`(${owned} or ${granted})`;
}
