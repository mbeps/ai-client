import type { ShareGrant } from "@/types/actions/sharing/share-grant";

export interface ShareGrantee extends ShareGrant {
  name: string;
  email: string;
}
