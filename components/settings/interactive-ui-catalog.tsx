"use client";

import { Bookmark, Eye, EyeOff, History, Info, LayoutGrid } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useCallback, useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { InteractiveUiCard } from "@/components/settings/interactive-ui-card";
import { RecentUiSpecsTab } from "@/components/settings/recent-ui-specs-tab";
import { SavedUiTemplatesTab } from "@/components/settings/saved-ui-templates-tab";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  InteractiveUICategory,
  InteractiveUiActionInfo,
  InteractiveUiComponentInfo,
} from "@/config/interactive-ui-catalog-meta";

const INTERACTIVE_UI_TABS = ["catalog", "saved", "recent"] as const;

export interface InteractiveUiCatalogProps {
  groups: [InteractiveUICategory, InteractiveUiComponentInfo[]][];
  actions: InteractiveUiActionInfo[];
}

/**
 * Interactive client view for `/settings/interactive-ui` supporting the
 * primitive Catalog, Saved Templates CRUD, and Recent spec discovery tabs
 * persisted via the `tab` query parameter.
 */
export function InteractiveUiCatalog({
  groups,
  actions,
}: InteractiveUiCatalogProps) {
  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsStringLiteral(INTERACTIVE_UI_TABS).withDefault("catalog"),
  );
  const allNames = useMemo(
    () => groups.flatMap(([, items]) => items.map((item) => item.name)),
    [groups],
  );
  const [openNames, setOpenNames] = useState<Set<string>>(() => new Set());
  const allExpanded = allNames.length > 0 && openNames.size === allNames.length;

  const handleToggleAll = useCallback(() => {
    setOpenNames((prev) =>
      prev.size === allNames.length ? new Set() : new Set(allNames),
    );
  }, [allNames]);

  const handleToggleOne = useCallback((name: string) => {
    setOpenNames((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }, []);

  return (
    <>
      <PageHeader
        icon={<LayoutGrid className="text-primary size-8" />}
        title="Interactive UI"
        description="Components, saved templates, and recent specs the assistant can render inline in chat or inside Canvas."
        action={
          activeTab === "catalog" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={allExpanded}
              onClick={handleToggleAll}
              className="gap-1.5"
            >
              {allExpanded ? (
                <>
                  <EyeOff className="size-3.5" />
                  <span>Hide all previews</span>
                </>
              ) : (
                <>
                  <Eye className="size-3.5" />
                  <span>Show all previews</span>
                </>
              )}
            </Button>
          ) : undefined
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "catalog" || value === "saved" || value === "recent") {
            void setActiveTab(value);
          }
        }}
        className="space-y-6"
      >
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-xl p-1 sm:inline-flex sm:h-9 sm:w-fit sm:rounded-lg sm:p-[3px]">
          <TabsTrigger
            value="catalog"
            className="flex-col gap-1 rounded-lg px-2 py-2.5 text-xs leading-tight whitespace-normal sm:flex-row sm:gap-1.5 sm:rounded-md sm:px-3 sm:py-1 sm:text-sm sm:whitespace-nowrap"
          >
            <LayoutGrid className="size-4 shrink-0 sm:size-3.5" />
            <span>Catalog</span>
          </TabsTrigger>
          <TabsTrigger
            value="saved"
            className="flex-col gap-1 rounded-lg px-2 py-2.5 text-xs leading-tight whitespace-normal sm:flex-row sm:gap-1.5 sm:rounded-md sm:px-3 sm:py-1 sm:text-sm sm:whitespace-nowrap"
          >
            <Bookmark className="size-4 shrink-0 sm:size-3.5" />
            <span>Saved Templates</span>
          </TabsTrigger>
          <TabsTrigger
            value="recent"
            className="flex-col gap-1 rounded-lg px-2 py-2.5 text-xs leading-tight whitespace-normal sm:flex-row sm:gap-1.5 sm:rounded-md sm:px-3 sm:py-1 sm:text-sm sm:whitespace-nowrap"
          >
            <History className="size-4 shrink-0 sm:size-3.5" />
            <span>Recent</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="catalog" className="space-y-8">
          <Alert>
            <Info className="size-4" />
            <AlertTitle>How Interactive UI is rendered</AlertTitle>
            <AlertDescription>
              The assistant renders inline widgets using fenced{" "}
              <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                ```spec
              </code>{" "}
              blocks in chat responses, or standalone dashboards and tools in
              Canvas via{" "}
              <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                manage_artifact
              </code>{" "}
              with{" "}
              <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                type: &quot;ui&quot;
              </code>
              .
            </AlertDescription>
          </Alert>

          {groups.map(([category, components]) => (
            <section key={category} className="space-y-2.5">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-base font-semibold tracking-tight">
                  {category}
                </h2>
                <span className="text-muted-foreground text-xs">
                  {components.length}{" "}
                  {components.length === 1 ? "component" : "components"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {components.map((component) => (
                  <InteractiveUiCard
                    key={component.name}
                    component={component}
                    showPreview={openNames.has(component.name)}
                    onTogglePreview={() => handleToggleOne(component.name)}
                  />
                ))}
              </div>
            </section>
          ))}

          <section className="space-y-2.5">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-base font-semibold tracking-tight">
                Supported Actions
              </h2>
              <span className="text-muted-foreground text-xs">
                {actions.length} {actions.length === 1 ? "action" : "actions"}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {actions.map((action) => (
                <Card key={action.name} className="py-3">
                  <CardHeader className="space-y-1 px-4">
                    <CardTitle className="font-mono text-sm font-semibold">
                      {action.name}
                    </CardTitle>
                    <CardDescription className="text-xs leading-relaxed">
                      {action.description}
                    </CardDescription>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                      <span className="text-muted-foreground">Params:</span>
                      {action.params.map((param) => (
                        <span
                          key={param.name}
                          className="bg-muted text-foreground/80 rounded-md px-1.5 py-0.5 font-mono"
                        >
                          {param.name}
                          {param.required ? "" : "?"}:{" "}
                          <span className="text-muted-foreground">
                            {param.type}
                          </span>
                        </span>
                      ))}
                    </div>
                  </CardHeader>
                </Card>
              ))}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="saved">
          <SavedUiTemplatesTab />
        </TabsContent>

        <TabsContent value="recent">
          <RecentUiSpecsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
