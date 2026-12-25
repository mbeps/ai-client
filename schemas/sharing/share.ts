import { z } from "zod";
import { RESOURCE_KINDS, ROLES } from "@/config/permissions";

export const shareTargetSchema = z.object({
  kind: z.enum(RESOURCE_KINDS),
  id: z.string().min(1),
});

export const addShareSchema = shareTargetSchema.extend({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(ROLES),
});

export const updateShareRoleSchema = shareTargetSchema.extend({
  granteeId: z.string().min(1),
  role: z.enum(ROLES),
});

export const removeShareSchema = shareTargetSchema.extend({
  granteeId: z.string().min(1),
});
