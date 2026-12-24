import type { z } from "zod";
import type { forgotPasswordSchema } from "@/schemas/auth/forgot-password";

/**
 * TypeScript type inferred from forgotPasswordSchema.
 * Used for type-safe form state and API payloads in password recovery flows.
 * Contains only the email field.
 *
 * @author Maruf Bepary
 */
export type ForgotPasswordForm = z.infer<typeof forgotPasswordSchema>;
