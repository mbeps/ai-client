import type { z } from "zod";
import type { passkeySchema } from "@/schemas/auth/passkey";

/**
 * TypeScript type inferred from passkeySchema.
 * Used for type-safe form state and API payloads in passkey registration flows.
 * Contains only the passkey name field.
 *
 * @author Maruf Bepary
 */
export type PasskeyForm = z.infer<typeof passkeySchema>;
