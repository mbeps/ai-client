"use client";

import { ExternalLink, type LucideIcon, X } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@/components/ui/responsive-dialog";
import { useIsMobile } from "@/hooks/use-is-mobile";

/**
 * Represents picker dialog props.
 *
 * @author Maruf Bepary
 */
export interface PickerDialogProps {
  /** Controlled open state */
  open?: boolean;
  /** Callback fired when open state changes */
  onOpenChange?: (open: boolean) => void;
  /** Custom trigger element */
  trigger?: React.ReactNode;

  /** Header title */
  title: string;
  /** Header description for screen readers */
  description?: string;

  /** Flag indicating whether the list is empty */
  isEmpty?: boolean;
  /** Icon shown in empty state */
  emptyIcon?: LucideIcon;
  /** Title text shown in empty state */
  emptyTitle?: string;
  /** Action link shown in empty state */
  emptyAction?: {
    label: string;
    href: string;
  };

  /** Management link shown on the bottom left */
  manageAction?: {
    label: string;
    href: string;
  };

  /** Optional action buttons placed before Dismiss */
  extraActions?: React.ReactNode;

  /** Dialog content body */
  children?: React.ReactNode;
}

/**
 * Unified dialog shell for chat resource pickers (tools, prompts, skills, knowledgebases).
 *
 * @author Maruf Bepary
 */
export function PickerDialog({
  open: controlledOpen,
  onOpenChange,
  trigger,
  title,
  description,
  isEmpty = false,
  emptyIcon: EmptyIcon,
  emptyTitle,
  emptyAction,
  manageAction,
  extraActions,
  children,
}: PickerDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isMobile = useIsMobile();
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!isControlled) {
      setInternalOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      {trigger && (
        <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
      )}
      <ResponsiveDialogContent
        className="flex max-h-[80vh] flex-col overflow-hidden p-0 md:max-h-[600px] md:max-w-lg"
        onOpenAutoFocus={(event) => {
          if (isMobile) {
            event.preventDefault();
            (event.target as HTMLElement).focus();
          }
        }}
      >
        <ResponsiveDialogHeader className="border-b px-4 py-3.5 pr-12">
          <ResponsiveDialogTitle className="text-base font-semibold">
            {title}
          </ResponsiveDialogTitle>
          {description && (
            <ResponsiveDialogDescription className="sr-only">
              {description}
            </ResponsiveDialogDescription>
          )}
        </ResponsiveDialogHeader>

        {isEmpty ? (
          <div className="text-muted-foreground px-4 py-8 text-center text-sm">
            {EmptyIcon && (
              <EmptyIcon className="text-primary mx-auto mb-3 h-8 w-8 opacity-40" />
            )}
            {emptyTitle && <p className="mb-2">{emptyTitle}</p>}
            {emptyAction && (
              <Link
                href={emptyAction.href}
                className="text-primary underline underline-offset-4"
                onClick={() => handleOpenChange(false)}
              >
                {emptyAction.label}
              </Link>
            )}
          </div>
        ) : (
          children
        )}

        <div className="bg-muted/20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
          {manageAction ? (
            <Button
              variant="outline"
              size="sm"
              asChild
              className="text-muted-foreground hover:text-foreground h-8 gap-1.5 text-xs"
            >
              <Link
                href={manageAction.href}
                onClick={() => handleOpenChange(false)}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{manageAction.label}</span>
              </Link>
            </Button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            {!isEmpty && extraActions}
            <Button
              size="sm"
              onClick={() => handleOpenChange(false)}
              className="gap-2 px-6"
            >
              <X className="h-4 w-4" />
              Dismiss
            </Button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
