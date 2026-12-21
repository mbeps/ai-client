"use client";

import { ArrowLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { SidebarUserFooter } from "@/components/sidebar/sidebar-user-footer";
import { SidebarWorkflows } from "@/components/sidebar/sidebar-workflows";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useSidebar } from "@/components/ui/sidebar";

function DrawerTabs({
  children,
}: {
  children: (openWorkflows: () => void) => ReactNode;
}) {
  const [tab, setTab] = useState("menu");
  const backRef = useRef<HTMLButtonElement>(null);
  const previousTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (tab === "menu") {
      previousTrigger.current?.focus();
    } else {
      backRef.current?.focus();
    }
  }, [tab]);

  return (
    <div className="flex min-h-0 flex-col">
      <DrawerTitle className="sr-only">Navigation</DrawerTitle>
      {tab !== "menu" && (
        <Button
          ref={backRef}
          variant="ghost"
          className="h-11 justify-start gap-2 px-2"
          aria-label="Back"
          onClick={() => {
            setTab("menu");
          }}
        >
          <ArrowLeft />
          Back
        </Button>
      )}

      {/* Keep menu triggers mounted so Back can return focus to the opener. */}
      <div
        hidden={tab !== "menu"}
        className={tab === "menu" ? "flex min-h-0 flex-col" : undefined}
        onClickCapture={(event) => {
          if (event.target instanceof Element) {
            previousTrigger.current = event.target.closest("button");
          }
        }}
      >
        <div className="min-h-0 overflow-y-auto overscroll-contain p-2">
          {children(() => setTab("workflows"))}
        </div>
        <SidebarUserFooter
          variant="trigger"
          onOpenAccount={() => setTab("account")}
        />
      </div>
      {tab !== "menu" && (
        <div className="min-h-0 overflow-y-auto overscroll-contain p-2">
          {tab === "workflows" ? (
            <SidebarWorkflows variant="panel" />
          ) : (
            <SidebarUserFooter variant="panel" />
          )}
        </div>
      )}
    </div>
  );
}

export function AppSidebarDrawer({
  children,
}: {
  children: (openWorkflows: () => void) => ReactNode;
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
          // The app header toggles the drawer through SidebarProvider, not DrawerTrigger.
          event.preventDefault();
          document
            .querySelector<HTMLElement>('[data-sidebar="trigger"]')
            ?.focus();
        }}
      >
        <DrawerTabs>{children}</DrawerTabs>
      </DrawerContent>
    </Drawer>
  );
}
