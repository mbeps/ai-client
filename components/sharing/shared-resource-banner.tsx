"use client";

import { Loader2, LogOut, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { removeShare } from "@/actions/sharing/remove-share";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/auth-client";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { Role } from "@/types/sharing/role";
import type { SharedAccess } from "@/types/sharing/shared-access";

const ROLE_LABELS: Record<Exclude<Role, "owner">, string> = {
  viewer: "Viewer",
  user: "User",
  editor: "Editor",
};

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
  const { data: session } = authClient.useSession();
  const [isLeaving, setIsLeaving] = useState(false);

  if (access.role === "owner") return null;

  const handleLeave = async () => {
    const userId = session?.user?.id;
    if (!userId || isLeaving) return;
    setIsLeaving(true);
    try {
      const res = await removeShare({ kind, id, granteeId: userId });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to leave share");
        return;
      }
      toast.success("Left shared resource");
      onLeft?.();
    } finally {
      setIsLeaving(false);
    }
  };

  return (
    <Alert>
      <Users className="h-4 w-4" />
      <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Shared by {access.ownerName} · {ROLE_LABELS[access.role]}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLeaving || !session?.user?.id}
          onClick={() => void handleLeave()}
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
            ? "You can use this resource in your chats, but cannot modify its settings."
            : "You can edit content and settings fields. Reference links, sharing, and deletion remain owner-only."}
      </AlertDescription>
    </Alert>
  );
}
