"use client";

import { ChevronRight, Languages, Workflow } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";

const WORKFLOW_NAVIGATION = [
  {
    route: ROUTES.WORKFLOWS.TRANSLATION,
    icon: Languages,
    color: "text-blue-500",
  },
  {
    route: ROUTES.WORKFLOWS.AUTOMATIONS,
    icon: Workflow,
    color: "text-amber-500",
  },
];

/**
 * Renders sidebar navigation entries for workflow routes.
 * Displays as a dropdown menu on desktop or as a flat panel list inside the mobile drawer.
 *
 * @param props.variant - Presentation mode: `"dropdown"` (default) or `"panel"`
 * @returns Workflow navigation menu item or group
 * @author Maruf Bepary
 */
export function SidebarWorkflows({
  variant = "dropdown",
}: {
  variant?: "dropdown" | "panel";
}) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  if (variant === "panel") {
    return (
      <SidebarGroup>
        <SidebarMenu>
          {WORKFLOW_NAVIGATION.map(({ route, icon: Icon, color }) => (
            <SidebarMenuItem key={route.path}>
              <SidebarMenuButton
                asChild
                isActive={pathname.startsWith(route.path)}
              >
                <Link href={route.path} onClick={() => setOpenMobile(false)}>
                  <Icon className={color} />
                  <span>{route.name}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    );
  }

  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            tooltip="Workflows"
            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            isActive={WORKFLOW_NAVIGATION.some(({ route }) =>
              pathname.startsWith(route.path),
            )}
          >
            <Workflow className="h-4 w-4" />
            <span>Workflows</span>
            <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 data-[state=open]:rotate-90" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-56 rounded-lg"
          side="right"
          align="start"
          sideOffset={4}
        >
          {WORKFLOW_NAVIGATION.map(({ route, icon: Icon, color }) => (
            <DropdownMenuItem key={route.path} asChild>
              <Link href={route.path} className="cursor-pointer">
                <Icon className={cn("mr-2 h-4 w-4", color)} />
                <span>{route.name}</span>
                {route === ROUTES.WORKFLOWS.AUTOMATIONS && (
                  <Badge
                    variant="outline"
                    className="ml-auto border-amber-500/30 bg-amber-500/10 px-1.5 py-0 font-mono text-[10px] font-semibold tracking-wider text-amber-700 uppercase dark:text-amber-300"
                  >
                    BETA
                  </Badge>
                )}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
