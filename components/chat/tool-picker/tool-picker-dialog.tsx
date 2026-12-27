"use client";

import { Wrench } from "lucide-react";
import { useState } from "react";
import { PickerDialog } from "@/components/chat/picker-dialog";
import { ToolPickerList } from "@/components/chat/tool-picker-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { resolveBadgeToolCount } from "@/lib/tools/count-selected-tools";
import type { ToolPickerDialogProps } from "@/types/components/chat/tool-picker/tool-picker-dialog";

/**
 * Dialog wrapper for ToolPickerList.
 *
 * @author Maruf Bepary
 */
export function ToolPickerDialog({
  servers = [],
  selectedTools,
  onToggleTool,
  onBulkSelect,
  supportsTools = true,
  trigger,
  excludedInternalToolIds,
  onSelectedCountChange,
}: ToolPickerDialogProps) {
  const [discoveredCount, setDiscoveredCount] = useState<{
    key: string;
    count: number;
  } | null>(null);
  const selectionKey = Array.from(selectedTools).sort().join("|");
  const knownCount = resolveBadgeToolCount({
    selectedTools,
    servers,
    excludedInternalToolIds,
  });
  const badgeCount =
    knownCount !== null
      ? knownCount
      : discoveredCount?.key === selectionKey
        ? discoveredCount.count
        : null;

  const handleSelectedCountChange = (count: number) => {
    setDiscoveredCount({ key: selectionKey, count });
    onSelectedCountChange?.(count);
  };

  return (
    <PickerDialog
      title="Select Tools"
      description="Choose tools and integrations to enable in your session"
      trigger={
        trigger || (
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            disabled={!supportsTools}
          >
            <Wrench className="mr-2 h-4 w-4" />
            {supportsTools ? "Select Tools" : "Tools Unsupported"}
            {badgeCount !== null && badgeCount > 0 && (
              <Badge
                variant="secondary"
                className="ml-auto px-1.5 py-0 font-mono text-[10px]"
              >
                {badgeCount}
              </Badge>
            )}
          </Button>
        )
      }
      manageAction={{
        label: "Manage Tools",
        href: ROUTES.SETTINGS.CONNECTORS.path,
      }}
    >
      <ToolPickerList
        servers={servers}
        selectedTools={selectedTools}
        onToggleTool={onToggleTool}
        onBulkSelect={onBulkSelect}
        excludedInternalToolIds={excludedInternalToolIds}
        onSelectedCountChange={handleSelectedCountChange}
        className="flex min-h-0 flex-1 flex-col p-4"
      />
    </PickerDialog>
  );
}
