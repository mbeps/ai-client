import { POLICY, ROLE_RANK } from "@/config/permissions";
import type { Action } from "@/types/sharing/action";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { Role } from "@/types/sharing/role";

/**
 * Pure policy check, safe for client components. `null` (no access) always denies.
 *
 * @param role - The caller's role on the resource, or `null` if none.
 * @param kind - Resource kind.
 * @param action - Action being attempted.
 */
export function can(
  role: Role | null,
  kind: ResourceKind,
  action: Action,
): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[POLICY[kind][action]];
}
