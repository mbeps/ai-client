"use client";

import { Loader2, Trash2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { addShare } from "@/actions/sharing/add-share";
import { listShares } from "@/actions/sharing/list-shares";
import { removeShare } from "@/actions/sharing/remove-share";
import { updateShareRole } from "@/actions/sharing/update-share-role";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GRANT_ROLE_LABELS, ROLES } from "@/config/permissions";
import type { ShareGrantee } from "@/types/actions/sharing/share-grantee";
import type { GrantRole } from "@/types/sharing/grant-role";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * Props for {@link SharingPanel}.
 */
interface SharingPanelProps {
  kind: ResourceKind;
  id: string;
}

/**
 * Reusable sharing management panel used by both ShareChatDialog and
 * resource Sharing tabs. Owner-only operations are enforced server-side.
 */
export function SharingPanel({ kind, id }: SharingPanelProps) {
  const [grantees, setGrantees] = useState<ShareGrantee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<GrantRole>("viewer");
  const [isAdding, setIsAdding] = useState(false);
  const [busyGranteeIds, setBusyGranteeIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const setGranteeBusy = useCallback((granteeId: string, busy: boolean) => {
    setBusyGranteeIds((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(granteeId);
      } else {
        next.delete(granteeId);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    void listShares({ kind, id })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setGrantees(res.value);
        } else {
          toast.error(res.error.message || "Failed to load shares");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [kind, id]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || isAdding) return;

    setIsAdding(true);
    try {
      const res = await addShare({ kind, id, email: trimmed, role });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to share resource");
        return;
      }
      setGrantees((prev) => {
        const exists = prev.some((g) => g.granteeId === res.value.granteeId);
        if (exists) {
          return prev.map((g) =>
            g.granteeId === res.value.granteeId ? res.value : g,
          );
        }
        return [...prev, res.value].sort((a, b) =>
          a.email.localeCompare(b.email),
        );
      });
      setEmail("");
      toast.success(`Shared with ${res.value.email}`);
    } finally {
      setIsAdding(false);
    }
  };

  const handleRoleChange = async (granteeId: string, nextRole: GrantRole) => {
    setGranteeBusy(granteeId, true);
    try {
      const res = await updateShareRole({
        kind,
        id,
        granteeId,
        role: nextRole,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to update role");
        return;
      }
      setGrantees((prev) =>
        prev.map((g) =>
          g.granteeId === granteeId ? { ...g, role: nextRole } : g,
        ),
      );
      toast.success("Role updated");
    } finally {
      setGranteeBusy(granteeId, false);
    }
  };

  const handleRemove = async (granteeId: string) => {
    setGranteeBusy(granteeId, true);
    try {
      const res = await removeShare({ kind, id, granteeId });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to remove share");
        return;
      }
      setGrantees((prev) => prev.filter((g) => g.granteeId !== granteeId));
      toast.success("Access removed");
    } finally {
      setGranteeBusy(granteeId, false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <Input
          type="email"
          placeholder="colleague@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isAdding}
          aria-label="User email"
          className="flex-1"
        />
        <Select
          value={role}
          onValueChange={(value) => setRole(value as GrantRole)}
          disabled={isAdding}
        >
          <SelectTrigger className="w-full sm:w-32" aria-label="Role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {GRANT_ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" disabled={isAdding || !email.trim()}>
          {isAdding ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <UserPlus className="mr-2 h-4 w-4" />
          )}
          Add
        </Button>
      </form>

      {isLoading ? (
        <div className="flex items-center justify-center py-6">
          <Loader2 className="text-muted-foreground h-5 w-5 animate-spin" />
        </div>
      ) : grantees.length === 0 ? (
        <p className="text-muted-foreground py-4 text-center text-sm">
          Not shared with anyone yet.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {grantees.map((grantee) => {
            const isBusy = busyGranteeIds.has(grantee.granteeId);
            return (
              <li
                key={grantee.granteeId}
                className="flex items-center justify-between gap-3 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm leading-tight font-medium">
                    {grantee.name}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    {grantee.email}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={grantee.role}
                    onValueChange={(value) =>
                      void handleRoleChange(
                        grantee.granteeId,
                        value as GrantRole,
                      )
                    }
                    disabled={isBusy}
                  >
                    <SelectTrigger
                      className="w-28"
                      aria-label={`Role for ${grantee.email}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {GRANT_ROLE_LABELS[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isBusy}
                    aria-label={`Remove ${grantee.email}`}
                    onClick={() => void handleRemove(grantee.granteeId)}
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="text-destructive h-4 w-4" />
                    )}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
