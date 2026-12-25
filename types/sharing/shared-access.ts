import type { Role } from "@/types/sharing/role";

/** Optional `access` field on list rows; absent for rows the user owns. */
export interface SharedAccess {
  role: Role;
  ownerId: string;
  ownerName: string;
}
