import type { GrantRole } from "@/types/sharing/grant-role";

/** Access grant pairing a grantee ID with their assigned role. */
export interface ShareGrant {
  granteeId: string;
  role: GrantRole;
}
