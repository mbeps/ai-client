import type { LucideIcon } from "lucide-react";
import type * as React from "react";
import type { Sidebar } from "@/components/ui/sidebar";

/**
 * Navigation item rendered in NavSidebarShell.
 */
export interface NavSidebarItem {
  name: string;
  href: string;
  icon: LucideIcon;
}

/**
 * Props for the NavSidebarShell component.
 */
export interface NavSidebarShellProps
  extends React.ComponentProps<typeof Sidebar> {
  navigation: NavSidebarItem[];
  headerContent: React.ReactNode;
  isItemActive?: (item: NavSidebarItem, pathname: string) => boolean;
}
