"use client";

import type * as React from "react";
import { useEffect } from "react";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useSidebar } from "@/components/ui/sidebar";

/**
 * Shared mobile bottom drawer synced with SidebarProvider state.
 * Restores focus to the header sidebar trigger on close because the app
 * header toggles the drawer through context rather than DrawerTrigger.
 */
export function MobileSidebarDrawer({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();

  useEffect(() => {
    if (!isMobile && openMobile) setOpenMobile(false);
  }, [isMobile, openMobile, setOpenMobile]);

  return (
    <Drawer
      open={isMobile && openMobile}
      onOpenChange={setOpenMobile}
      autoFocus
    >
      <DrawerContent
        aria-describedby={undefined}
        className="pb-[env(safe-area-inset-bottom)] data-[vaul-drawer-direction=bottom]:max-h-[90dvh] [&_[data-sidebar=menu-button]]:min-h-11"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document
            .querySelector<HTMLElement>('[data-sidebar="trigger"]')
            ?.focus();
        }}
      >
        <div className="flex min-h-0 flex-col">
          <DrawerTitle className="sr-only">Navigation</DrawerTitle>
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
