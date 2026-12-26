"use client";

import { ArrowLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MobileSidebarDrawer } from "@/components/sidebar/mobile-sidebar-drawer";
import { SidebarUserFooter } from "@/components/sidebar/sidebar-user-footer";
import { SidebarWorkflows } from "@/components/sidebar/sidebar-workflows";
import { Button } from "@/components/ui/button";

/**
 * Manages tabbed navigation inside the mobile sidebar drawer.
 * Keeps menu triggers mounted while hidden so focus returns to the opener when navigating back.
 *
 * @param props.children - Render prop receiving a callback to open the workflows panel
 * @returns Drawer tab content with back navigation
 * @author Maruf Bepary
 */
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
    <>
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
    </>
  );
}

/**
 * Mobile sidebar drawer wrapper with tabbed views for the main menu, workflows, and account.
 *
 * @param props.children - Render prop receiving a callback to open the workflows panel
 * @returns Mobile sidebar drawer component
 * @author Maruf Bepary
 */
export function AppSidebarDrawer({
  children,
}: {
  children: (openWorkflows: () => void) => ReactNode;
}) {
  return (
    <MobileSidebarDrawer>
      <DrawerTabs>{children}</DrawerTabs>
    </MobileSidebarDrawer>
  );
}
