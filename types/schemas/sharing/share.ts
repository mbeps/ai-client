import type { z } from "zod";
import type {
  addShareSchema,
  removeShareSchema,
  shareTargetSchema,
  updateShareRoleSchema,
} from "@/schemas/sharing/share";

/** Validated resource target identifier for sharing operations. */
export type ShareTargetInput = z.infer<typeof shareTargetSchema>;
/** Validated input for granting a user access to a shared resource. */
export type AddShareInput = z.infer<typeof addShareSchema>;
/** Validated input for changing an existing grantee's role on a shared resource. */
export type UpdateShareRoleInput = z.infer<typeof updateShareRoleSchema>;
/** Validated input for revoking a user's access to a shared resource. */
export type RemoveShareInput = z.infer<typeof removeShareSchema>;
