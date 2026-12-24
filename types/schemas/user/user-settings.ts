import type { z } from "zod";
import type { userSettingsSchema } from "@/schemas/user/user-settings";

/**
 * Type-safe interface for user settings forms and state.
 * Derived from userSettingsSchema for consistency across UI components and server actions.
 *
 * @author Maruf Bepary
 */
export type UserSettingsFormData = z.infer<typeof userSettingsSchema>;
