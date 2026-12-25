import type { GrantRole } from "@/types/sharing/grant-role";

export interface ShareGrant {
  granteeId: string;
  role: GrantRole;
}
