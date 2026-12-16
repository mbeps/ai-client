import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";

/**
 * Checks whether memory is enabled for a user.
 * Defaults to `true` when no settings row exists; fails closed to `false` on error.
 *
 * @param userId - Authenticated user ID
 * @returns `true` if memory is enabled, `false` if disabled or on error
 * @author Maruf Bepary
 */
export async function isMemoryEnabledForUser(userId: string): Promise<boolean> {
  try {
    const settings = await getUserSettingsByUserId(userId);
    return settings?.memoryEnabled !== false;
  } catch {
    return false;
  }
}
