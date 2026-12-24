/**
 * Determines whether the trigger payload belongs to a different user, or lacks user attribution.
 * Fails closed: if userId is specified, any missing payload, missing userId, or mismatched userId
 * is treated as mismatched to prevent cross-tenant leakage.
 *
 * @param payloadData - Target payload data
 * @param userId - Optional user identifier to verify against
 * @returns True if the payload does not belong to the user; false if it matches or if no userId was specified
 * @author Maruf Bepary
 */
export function isMismatchedUser(
  payloadData?: Record<string, unknown> | null,
  userId?: string,
): boolean {
  if (!userId) return false;
  return !payloadData?.userId || payloadData.userId !== userId;
}
