"use client";

import {
  Binary,
  CheckCircle2,
  CircleSlash,
  Edit2,
  MessageSquare,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { memo } from "react";
import { ModelCapabilityBadges } from "@/components/settings/providers/model-table/model-capability-badges";
import { ModelContextCell } from "@/components/settings/providers/model-table/model-context-cell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TableCell, TableRow } from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import type { ModelTableRowProps } from "@/types/components/settings/providers/model-table/model-table-row";

/**
 * Resolves the icon component for a model type.
 *
 * @param modelType - Target model type
 * @returns Lucide icon component
 * @author Maruf Bepary
 */
function getModelTypeIcon(modelType: string | null | undefined) {
  if (modelType === "embedding") return Binary;
  if (modelType === "both") return Sparkles;
  return MessageSquare;
}

/**
 * Renders one model row; memoized so selecting one row does not re-render siblings.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export const ModelTableRow = memo(function ModelTableRow({
  model,
  providerName,
  isSelected,
  isBusy,
  onToggleSelect,
  onToggleEnabled,
  onDelete,
}: ModelTableRowProps) {
  const ModelTypeIcon = getModelTypeIcon(model.modelType);

  return (
    <TableRow data-state={isSelected && "selected"}>
      <TableCell className="px-2">
        <Checkbox
          checked={isSelected}
          disabled={isBusy}
          onCheckedChange={() => onToggleSelect(model.id)}
          aria-label={`Select ${model.label}`}
        />
      </TableCell>
      <TableCell className="max-w-[260px] px-2 md:max-w-[320px]">
        <div className="min-w-0 space-y-0.5">
          <div className="truncate font-medium" title={model.label}>
            {model.label}
          </div>
          <div
            className="text-muted-foreground truncate font-mono text-xs"
            title={model.modelId}
          >
            {model.modelId}
          </div>
        </div>
      </TableCell>
      <TableCell
        className="hidden max-w-[120px] truncate 2xl:table-cell"
        title={providerName}
      >
        {providerName}
      </TableCell>
      <TableCell className="px-2">
        <Badge variant="outline" className="gap-1 px-1.5 capitalize">
          <ModelTypeIcon className="size-3 shrink-0" />
          {model.modelType}
        </Badge>
      </TableCell>
      <TableCell className="px-2">
        <ModelCapabilityBadges model={model} />
      </TableCell>
      <TableCell className="px-2">
        <ModelContextCell model={model} />
      </TableCell>
      <TableCell className="px-2">
        <div className="flex justify-end gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="size-7 p-0"
                disabled={isBusy}
                onClick={() => onToggleEnabled(model, !model.isEnabled)}
                aria-label={model.isEnabled ? "Disable model" : "Enable model"}
              >
                {model.isEnabled ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <CircleSlash className="h-4 w-4 text-amber-500" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {model.isEnabled ? "Disable Model" : "Enable Model"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="size-7 p-0"
                disabled={isBusy}
                asChild
              >
                <Link
                  href={ROUTES.SETTINGS.MODELS.detail(model.id)}
                  aria-label="Edit Model"
                >
                  <Edit2 className="h-4 w-4" />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit Model</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="destructive"
                className="size-7 p-0"
                disabled={isBusy}
                onClick={() => onDelete(model)}
                aria-label="Delete model"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete Model</TooltipContent>
          </Tooltip>
        </div>
      </TableCell>
    </TableRow>
  );
});
