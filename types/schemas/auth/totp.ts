import type { z } from "zod";
import type { totpSchema } from "@/schemas/auth/totp";

/**
 * TypeScript type inferred from totpSchema.
 * Used for type-safe form state and API payloads in TOTP verification flows.
 * Contains only the 6-digit TOTP code field.
 *
 * @author Maruf Bepary
 */
export type TotpFormData = z.infer<typeof totpSchema>;
