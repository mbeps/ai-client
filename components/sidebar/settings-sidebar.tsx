"use client";

import {
  ArrowLeftRight,
  Brain,
  BrainCircuit,
  Command,
  Database,
  HardDrive,
  LayoutDashboard,
  LayoutGrid,
  Plug,
  Settings,
  Wrench,
} from "lucide-react";
import type * as React from "react";
import { NavSidebarShell } from "@/components/sidebar/nav-sidebar-shell";
import type { Sidebar } from "@/components/ui/sidebar";
import { ROUTES } from "@/config/routes";
import type { NavSidebarItem } from "@/types/components/sidebar/nav-sidebar-shell";

const SETTINGS_NAVIGATION: NavSidebarItem[] = [
  {
    name: "Dashboard",
    href: ROUTES.SETTINGS.DASHBOARD.path,
    icon: LayoutDashboard,
  },
  {
    name: "General",
    href: ROUTES.SETTINGS.APP.path,
    icon: Settings,
  },
  {
    name: "Providers",
    href: ROUTES.SETTINGS.PROVIDERS.path,
    icon: Database,
  },
  {
    name: "Prompts",
    href: ROUTES.SETTINGS.PROMPTS.path,
    icon: Command,
  },
  {
    name: "Skills",
    href: ROUTES.SETTINGS.SKILLS.path,
    icon: BrainCircuit,
  },
  {
    name: "Memory",
    href: ROUTES.SETTINGS.MEMORY.path,
    icon: Brain,
  },
  {
    name: "Connectors",
    href: ROUTES.SETTINGS.CONNECTORS.path,
    icon: Plug,
  },
  {
    name: "Internal Tools",
    href: ROUTES.SETTINGS.TOOLS.path,
    icon: Wrench,
  },
  {
    name: "Interactive UI",
    href: ROUTES.SETTINGS.INTERACTIVE_UI.path,
    icon: LayoutGrid,
  },
  {
    name: "Storage",
    href: ROUTES.SETTINGS.STORAGE.path,
    icon: HardDrive,
  },
  {
    name: "Import / Export",
    href: ROUTES.SETTINGS.DATA.path,
    icon: ArrowLeftRight,
  },
];

const SETTINGS_PREFIX_ROUTES: Record<string, readonly string[]> = {
  Dashboard: [ROUTES.SETTINGS.DASHBOARD.path],
  Connectors: [ROUTES.SETTINGS.CONNECTORS.path],
  Providers: [ROUTES.SETTINGS.PROVIDERS.path, ROUTES.SETTINGS.MODELS.basePath],
  Prompts: [ROUTES.SETTINGS.PROMPTS.path],
  Skills: [ROUTES.SETTINGS.SKILLS.path],
  "Internal Tools": [ROUTES.SETTINGS.TOOLS.path],
  "Interactive UI": [ROUTES.SETTINGS.INTERACTIVE_UI.path],
  Memory: [ROUTES.SETTINGS.MEMORY.path],
  Storage: [ROUTES.SETTINGS.STORAGE.path],
  "Import / Export": [ROUTES.SETTINGS.DATA.path],
};

/**
 * Sidebar for the /settings section.
 * Provides navigation to General (app preferences), Connectors (MCP server management), and Prompts (slash-command shortcuts).
 * "Back to Home" button returns to main chat interface. Active route is highlighted based on `pathname`.
 *
 * @see ROUTES.SETTINGS for available settings page routes
 */
export function SettingsSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  return (
    <NavSidebarShell
      {...props}
      navigation={SETTINGS_NAVIGATION}
      isItemActive={(item, pathname) => {
        if (pathname === item.href) return true;
        const prefixes = SETTINGS_PREFIX_ROUTES[item.name];
        return prefixes
          ? prefixes.some((prefix) => pathname.startsWith(prefix))
          : false;
      }}
      headerContent={
        <div className="px-3 py-2">
          <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
          <p className="text-muted-foreground text-xs">
            Manage your application preferences
          </p>
        </div>
      }
    />
  );
}
