import type { z } from "zod";
import type {
  addShareSchema,
  removeShareSchema,
  shareTargetSchema,
  updateShareRoleSchema,
} from "@/schemas/sharing/share";

export type ShareTargetInput = z.infer<typeof shareTargetSchema>;
export type AddShareInput = z.infer<typeof addShareSchema>;
export type UpdateShareRoleInput = z.infer<typeof updateShareRoleSchema>;
export type RemoveShareInput = z.infer<typeof removeShareSchema>;
