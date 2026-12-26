"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { removeShare } from "@/actions/sharing/remove-share";
import { authClient } from "@/lib/auth/auth-client";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * Options for the {@link useLeaveShare} hook.
 */
interface UseLeaveShareOptions {
  kind: ResourceKind;
  id: string;
  label?: string;
  onLeft?: () => void;
}

/**
 * Shared client hook for removing the current user's own share grant on a
 * shared resource, with loading state and toast feedback.
 */
export function useLeaveShare({
  kind,
  id,
  label = "resource",
  onLeft,
}: UseLeaveShareOptions) {
  const { data: session } = authClient.useSession();
  const [isLeaving, setIsLeaving] = useState(false);

  const leaveShare = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId || isLeaving) return;
    setIsLeaving(true);
    try {
      const res = await removeShare({ kind, id, granteeId: userId });
      if (!res.ok) {
        toast.error(res.error.message || `Failed to leave ${label}`);
        return;
      }
      toast.success(`Left shared ${label}`);
      onLeft?.();
    } finally {
      setIsLeaving(false);
    }
  }, [session?.user?.id, isLeaving, kind, id, label, onLeft]);

  return {
    leaveShare,
    isLeaving,
    canLeave: Boolean(session?.user?.id),
  };
}
