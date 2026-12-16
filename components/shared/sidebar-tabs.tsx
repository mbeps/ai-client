import type * as React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/**
 * A layout component that positions tabs vertically on the right side of the content.
 * Wraps the standard Shadcn UI Tabs component but applies sidebar-style layout.
 *
 * @param props Standard Tabs components props
 */
export function SidebarTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return (
    <Tabs
      orientation="vertical"
      className={cn(
        "flex w-full min-w-0 flex-col items-start gap-8 md:flex-row-reverse",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The list container for sidebar tabs, styled as a vertical column.
 */
export function SidebarTabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsList>) {
  return (
    <TabsList
      className={cn(
        "border-border flex h-auto w-full shrink-0 flex-col items-stretch gap-1 rounded-none border-l bg-transparent p-0 md:w-52",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Individual tab trigger for the sidebar, styled to look like a navigation link.
 */
export function SidebarTabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      className={cn(
        "hover:bg-muted/30 data-[state=active]:border-primary data-[state=active]:bg-muted/50 data-[state=active]:text-primary h-auto justify-start rounded-none border-0 border-l-2 border-transparent px-4 py-3 text-left font-sans font-medium whitespace-normal transition-all data-[state=active]:shadow-none",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Content region for sidebar tabs.
 * Enforces `min-w-0` and `w-full` so wide children (such as data tables) shrink
 * inside the `md:flex-row-reverse` container and scroll internally instead of
 * overflowing past the left edge.
 *
 * @param props Standard TabsContent component props.
 */
export function SidebarTabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsContent>) {
  return <TabsContent className={cn("w-full min-w-0", className)} {...props} />;
}
