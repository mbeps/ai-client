import type { z } from "zod";
import type {
  qrSchema,
  twoFactorAuthSchema,
} from "@/schemas/auth/two-factor-auth";

/**
 * TypeScript type inferred from twoFactorAuthSchema.
 * Used for type-safe form state and API payloads during 2FA configuration flows.
 * Contains only the password field for re-authentication.
 *
 * @author Maruf Bepary
 */
export type TwoFactorAuthForm = z.infer<typeof twoFactorAuthSchema>;

/**
 * TypeScript type inferred from qrSchema.
 * Used for type-safe form state and API payloads during 2FA enrollment/verification flows.
 * Contains only the 6-digit TOTP token field.
 *
 * @author Maruf Bepary
 */
export type QrForm = z.infer<typeof qrSchema>;
