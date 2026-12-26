"use client";

import { MoreHorizontal, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  MenuItem,
  ResponsiveMenuProps,
} from "@/types/components/shared/responsive-menu";

/**
 * Renders a single menu item entry for the desktop dropdown menu variant.
 */
function renderDesktopMenuItem(item: MenuItem, key: React.Key) {
  const destructiveClass = item.isDestructive
    ? "focus:bg-destructive focus:text-destructive-foreground"
    : undefined;

  return (
    <Fragment key={key}>
      {item.separator && <DropdownMenuSeparator />}
      {item.href ? (
        <DropdownMenuItem
          asChild
          className={destructiveClass}
          onClick={item.onClick}
        >
          <Link href={item.href} className="flex w-full items-center">
            {item.icon}
            {item.label}
          </Link>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem className={destructiveClass} onClick={item.onClick}>
          {item.icon}
          {item.label}
        </DropdownMenuItem>
      )}
    </Fragment>
  );
}

/**
 * Adaptive menu component that renders as a DropdownMenu on desktop and a Drawer on mobile.
 * Filters hidden items and executes callbacks when menu items are clicked. Automatically
 * closes the menu after selection. Use with `useMobile()` hook to detect viewport size.
 *
 * @param props.trigger - Custom button element for opening the menu; uses default three-dot icon if not provided
 * @param props.title - Drawer header text (mobile only)
 * @param props.items - Menu items with destructive state, separators, and optional sub-items
 * @param props.isMobile - Toggles between Drawer (true) and DropdownMenu (false) layouts
 * @see {@link useResponsiveMenu} for recommended setup with mobile detection
 */
export function ResponsiveMenu({
  trigger,
  menuContentClassName,
  title,
  items,
  isMobile,
}: ResponsiveMenuProps) {
  const [open, setOpen] = useState(false);

  const visibleItems = items.filter((item) => !item.hidden);
  const mobileItems = visibleItems.flatMap((item) =>
    item.subItems ? item.subItems.filter((sub) => !sub.hidden) : [item],
  );

  const defaultTrigger = (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8"
      aria-label={title || "Open menu"}
    >
      <MoreHorizontal className="h-4 w-4" />
    </Button>
  );

  return (
    <>
      {isMobile ? (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerTrigger asChild>{trigger ?? defaultTrigger}</DrawerTrigger>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle>{title}</DrawerTitle>
            </DrawerHeader>
            <div className="space-y-2 p-4">
              {mobileItems.map((item, i) => {
                const displayLabel = item.mobileLabel ?? item.label;
                return item.href ? (
                  <Button
                    key={i}
                    asChild
                    variant={item.isDestructive ? "destructive" : "outline"}
                    className="w-full justify-start"
                  >
                    <Link
                      href={item.href}
                      onClick={() => {
                        item.onClick?.();
                        setOpen(false);
                      }}
                    >
                      {item.icon}
                      {displayLabel}
                    </Link>
                  </Button>
                ) : (
                  <Button
                    key={i}
                    variant={item.isDestructive ? "destructive" : "outline"}
                    className="w-full justify-start"
                    onClick={() => {
                      item.onClick?.();
                      setOpen(false);
                    }}
                  >
                    {item.icon}
                    {displayLabel}
                  </Button>
                );
              })}
            </div>
            <DrawerFooter className="pt-2">
              <DrawerClose asChild>
                <Button variant="outline">
                  <X className="mr-2 h-4 w-4" />
                  Cancel
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      ) : (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            {trigger ?? defaultTrigger}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={menuContentClassName}>
            {visibleItems.map((item, i) => {
              if (!item.subItems) {
                return renderDesktopMenuItem(item, i);
              }
              const visibleSubItems = item.subItems.filter(
                (sub) => !sub.hidden,
              );
              if (visibleSubItems.length === 0) return null;

              return (
                <Fragment key={i}>
                  {item.separator && <DropdownMenuSeparator />}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="gap-2">
                      {item.icon}
                      {item.label}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {visibleSubItems.map((sub, j) =>
                        renderDesktopMenuItem(sub, j),
                      )}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </Fragment>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
