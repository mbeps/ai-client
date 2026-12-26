"use client";

import { Loader2, LogOut, Users } from "lucide-react";
import { useLeaveShare } from "@/components/sharing/use-leave-share";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { GRANT_ROLE_LABELS } from "@/config/permissions";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { SharedAccess } from "@/types/sharing/shared-access";

/**
 * Props for {@link SharedResourceBanner}.
 */
interface SharedResourceBannerProps {
  kind: ResourceKind;
  id: string;
  access: SharedAccess;
  onLeft?: () => void;
}

/**
 * Banner displayed on shared resource detail pages for non-owners,
 * showing owner attribution, granted role, and a "Leave share" action.
 */
export function SharedResourceBanner({
  kind,
  id,
  access,
  onLeft,
}: SharedResourceBannerProps) {
  const { leaveShare, isLeaving, canLeave } = useLeaveShare({
    kind,
    id,
    onLeft,
  });

  if (access.role === "owner") return null;

  return (
    <Alert>
      <Users className="h-4 w-4" />
      <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Shared by {access.ownerName} · {GRANT_ROLE_LABELS[access.role]}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLeaving || !canLeave}
          onClick={() => void leaveShare()}
        >
          {isLeaving ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="mr-1.5 h-3.5 w-3.5" />
          )}
          Leave share
        </Button>
      </AlertTitle>
      <AlertDescription>
        {access.role === "viewer"
          ? "You have read-only access to this resource."
          : access.role === "user"
            ? "You can use this resource, but cannot modify its settings."
            : "You can edit content and settings fields. Reference links, sharing, and deletion remain owner-only."}
      </AlertDescription>
    </Alert>
  );
}
