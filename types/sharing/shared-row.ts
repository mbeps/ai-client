import type { SharedAccess } from "@/types/sharing/shared-access";

/** A resource shared with the caller, paired with the caller's access. */
export interface SharedRow {
  entity: Record<string, unknown> & { userId: string };
  access: SharedAccess;
}
