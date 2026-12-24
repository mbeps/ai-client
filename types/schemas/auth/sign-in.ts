import type { z } from "zod";
import type { signInSchema } from "@/schemas/auth/sign-in";

/**
 * TypeScript type inferred from signInSchema.
 * Used for type-safe form state, validation results, and API payloads in sign-in flows.
 * Includes email and password fields.
 *
 * @author Maruf Bepary
 */
export type SignInForm = z.infer<typeof signInSchema>;
