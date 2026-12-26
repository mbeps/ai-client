import { z } from "zod";
import { RESOURCE_KINDS, ROLES } from "@/config/permissions";

/**
 * Validation schema identifying a shareable resource by kind and ID.
 *
 * @author Maruf Bepary
 */
export const shareTargetSchema = z.object({
  kind: z.enum(RESOURCE_KINDS),
  id: z.string().min(1),
});

/**
 * Validation schema for granting a user access to a shareable resource by email.
 *
 * @author Maruf Bepary
 */
export const addShareSchema = shareTargetSchema.extend({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(ROLES),
});

/**
 * Validation schema for changing an existing grantee's role on a shared resource.
 *
 * @author Maruf Bepary
 */
export const updateShareRoleSchema = shareTargetSchema.extend({
  granteeId: z.string().min(1),
  role: z.enum(ROLES),
});

/**
 * Validation schema for revoking a grantee's access to a shared resource.
 *
 * @author Maruf Bepary
 */
export const removeShareSchema = shareTargetSchema.extend({
  granteeId: z.string().min(1),
});
