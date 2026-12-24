"use client";

import { Button } from "@/components/ui/button";
import type { EntityDetailHeaderProps } from "@/types/components/shared/entity-detail-header";

/**
 * Standardised header layout for entity detail pages (Assistants, Projects, etc.).
 * Renders an avatar icon, entity title and description, alongside a primary call-to-action button.
 *
 * @author Maruf Bepary
 */
export function EntityDetailHeader({
  icon,
  title,
  description,
  action,
  actionLabel,
  actionIcon,
  onAction,
}: EntityDetailHeaderProps) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div className="flex items-center gap-4">
        <div className="bg-primary/10 flex h-16 w-16 shrink-0 items-center justify-center rounded-full">
          {icon}
        </div>
        <div>
          <h1 className="text-3xl font-bold">{title}</h1>
          {description && (
            <p className="text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      {action ? (
        action
      ) : actionLabel && onAction ? (
        <Button onClick={onAction} size="lg" className="w-full md:w-auto">
          {actionIcon && <span className="mr-2">{actionIcon}</span>}
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
