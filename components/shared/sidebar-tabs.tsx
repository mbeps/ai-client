"use client";

import { ChevronDown } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/**
 * Active tab selection state emitted by {@link SidebarTabs}.
 */
interface SidebarTabsSelection {
  value: string;
  onValueChange: (value: string) => void;
}

/**
 * Configuration for a single tab item rendered inside {@link SidebarTabs}.
 */
interface SidebarTabItem {
  value: string;
  label: string;
  icon?: ReactNode;
  adornment?: ReactNode;
  className?: string;
}

const SidebarTabsContext = createContext<SidebarTabsSelection | null>(null);
const DESKTOP_QUERY = "(min-width: 48rem)";

/** Shares one controlled selection between the desktop rail and mobile drawer. */
export function SidebarTabs({
  className,
  value,
  onValueChange,
  ...props
}: Omit<
  ComponentProps<typeof Tabs>,
  "value" | "onValueChange" | "defaultValue"
> &
  SidebarTabsSelection) {
  return (
    <SidebarTabsContext value={{ value, onValueChange }}>
      <Tabs
        orientation="vertical"
        value={value}
        onValueChange={onValueChange}
        className={cn(
          "flex w-full min-w-0 flex-col items-start gap-8 max-md:gap-4 md:flex-row-reverse",
          className,
        )}
        {...props}
      />
    </SidebarTabsContext>
  );
}

/** Renders both section navigators from the same list of available destinations. */
export function SidebarTabsList({
  className,
  items,
}: {
  className?: string;
  items: SidebarTabItem[];
}) {
  const selection = useContext(SidebarTabsContext);
  const [open, setOpen] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const closeOnDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [open]);

  if (!selection) {
    throw new Error("SidebarTabsList must be used inside SidebarTabs");
  }

  const current = items.find((item) => item.value === selection.value);

  return (
    <>
      <TabsList
        ref={railRef}
        className={cn(
          "border-border hidden h-auto w-full shrink-0 flex-col items-stretch gap-1 rounded-none border-l bg-transparent p-0 md:flex md:w-52",
          className,
        )}
      >
        {items.map(({ value, label, icon, adornment, className }) => (
          <TabsTrigger
            key={value}
            value={value}
            tabIndex={value === selection.value ? 0 : -1}
            className={cn(
              "hover:bg-muted/30 data-[state=active]:border-primary data-[state=active]:bg-muted/50 data-[state=active]:text-primary h-auto justify-start rounded-none border-0 border-l-2 border-transparent px-4 py-3 text-left font-sans font-medium whitespace-normal transition-all data-[state=active]:shadow-none",
              className,
            )}
          >
            {icon}
            <span>{label}</span>
            {adornment}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="w-full shrink-0 px-2 md:hidden">
        <Drawer open={open} onOpenChange={setOpen} autoFocus>
          <DrawerTrigger asChild>
            <Button variant="outline" className="w-full justify-start">
              {current?.icon}
              <span className="min-w-0 flex-1 truncate text-left">
                {current?.label ?? "Sections"}
              </span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </DrawerTrigger>
          <DrawerContent
            aria-describedby={undefined}
            className="data-[vaul-drawer-direction=bottom]:max-h-[80dvh]"
            onCloseAutoFocus={(event) => {
              // The drawer trigger is hidden after crossing the breakpoint.
              if (!window.matchMedia(DESKTOP_QUERY).matches) return;
              event.preventDefault();
              railRef.current
                ?.querySelector<HTMLElement>('[aria-selected="true"]')
                ?.focus();
            }}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
              <DrawerTitle>Sections</DrawerTitle>
              <DrawerClose asChild>
                <Button variant="ghost">Close</Button>
              </DrawerClose>
            </div>
            <div className="min-h-0 overflow-y-auto px-4 pb-4">
              {items.map(({ value, label, icon, adornment, className }) => (
                <DrawerClose key={value} asChild>
                  <Button
                    variant={value === selection.value ? "secondary" : "ghost"}
                    aria-current={
                      value === selection.value ? "true" : undefined
                    }
                    className={cn("min-h-11 w-full justify-start", className)}
                    onClick={() => {
                      if (value !== selection.value)
                        selection.onValueChange(value);
                    }}
                  >
                    {icon}
                    <span>{label}</span>
                    {adornment}
                  </Button>
                </DrawerClose>
              ))}
            </div>
          </DrawerContent>
        </Drawer>
      </div>
    </>
  );
}

/** Keeps wide panel children from expanding the desktop flex row. */
export function SidebarTabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsContent>) {
  return <TabsContent className={cn("w-full min-w-0", className)} {...props} />;
}
