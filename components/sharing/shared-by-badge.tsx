"use client";

import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/sharing/role";
import type { SharedAccess } from "@/types/sharing/shared-access";

const ROLE_LABELS: Record<Exclude<Role, "owner">, string> = {
  viewer: "Viewer",
  user: "User",
  editor: "Editor",
};

interface SharedByBadgeProps {
  access?: SharedAccess;
  className?: string;
}

/**
 * Compact attribution badge shown on shared entity cards and detail headers.
 * Renders nothing for owned resources.
 */
export function SharedByBadge({ access, className }: SharedByBadgeProps) {
  if (!access || access.role === "owner") return null;

  return (
    <Badge
      variant="secondary"
      className={cn("inline-flex items-center gap-1 text-[10px]", className)}
    >
      <Users className="h-2.5 w-2.5" />
      Shared by {access.ownerName} · {ROLE_LABELS[access.role]}
    </Badge>
  );
}
