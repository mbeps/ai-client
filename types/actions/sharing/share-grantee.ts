import type { ShareGrant } from "@/types/actions/sharing/share-grant";

/** Share grant enriched with the grantee's display name and email. */
export interface ShareGrantee extends ShareGrant {
  name: string;
  email: string;
}
