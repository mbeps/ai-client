import type { z } from "zod";
import type { resetPasswordSchema } from "@/schemas/auth/reset-password";

/**
 * TypeScript type inferred from resetPasswordSchema.
 * Used for type-safe form state and API payloads in password reset flows.
 * Contains only the password field.
 *
 * @author Maruf Bepary
 */
export type ResetPasswordForm = z.infer<typeof resetPasswordSchema>;
