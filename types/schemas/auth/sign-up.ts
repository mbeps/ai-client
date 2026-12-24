import type { z } from "zod";
import type { signUpSchema } from "@/schemas/auth/sign-up";

/**
 * TypeScript type inferred from signUpSchema.
 * Used for type-safe form state, validation results, and API payloads in registration flows.
 * Includes name, email, and password fields.
 *
 * @author Maruf Bepary
 */
export type SignUpForm = z.infer<typeof signUpSchema>;
