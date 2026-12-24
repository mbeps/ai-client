import type { z } from "zod";
import type { profileUpdateSchema } from "@/schemas/user/profile-update";

/**
 * TypeScript type inferred from profileUpdateSchema.
 * Used for type-safe form state and API payloads in profile update flows.
 * Contains only the name field.
 *
 * @author Maruf Bepary
 */
export type ProfileUpdateFormData = z.infer<typeof profileUpdateSchema>;
