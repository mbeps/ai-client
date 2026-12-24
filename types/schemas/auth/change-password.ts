import type { z } from "zod";
import type { changePasswordSchema } from "@/schemas/auth/change-password";

/**
 * TypeScript type inferred from changePasswordSchema.
 * Used for type-safe form state and API payloads in password change flows.
 * Includes currentPassword, newPassword, and revokeOtherSessions fields.
 *
 * @author Maruf Bepary
 */
export type ChangePasswordFormData = z.infer<typeof changePasswordSchema>;
