import type { Role } from "@/types/sharing/role";

/** Result of resolving what a user may do with one resource. */
export interface ResourceAccess {
  role: Role;
  ownerId: string;
}
