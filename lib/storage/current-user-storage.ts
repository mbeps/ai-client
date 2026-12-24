import { headers } from "next/headers";
import { auth } from "@/lib/auth/auth";
import {
  getMaxStorageBytes,
  isUserStorageFull,
} from "@/lib/storage/storage-quota";

/**
 * Checks whether the current session user's storage is at or above capacity.
 * Short-circuits with zero auth/DB calls when `MAX_STORAGE_MB` is unset, and
 * returns `false` when unauthenticated so downstream handlers return UNAUTHORIZED.
 */
export async function isCurrentUserStorageFull(): Promise<boolean> {
  if (getMaxStorageBytes() === null) {
    return false;
  }
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return false;
  }
  return isUserStorageFull(session.user.id);
}
