"use client";

import { Bot, FolderOpen, Globe, SlidersHorizontal } from "lucide-react";
import * as React from "react";
import {
  EntityMultiSelect,
  type EntitySelectItem,
} from "@/components/shared/entity-multi-select";
import { Badge } from "@/components/ui/badge";
import { useAppStore } from "@/lib/store/use-app-store";
import { cn } from "@/lib/utils";

export interface ScopeConfiguratorProps {
  projectIds: string[];
  onProjectIdsChange: (ids: string[]) => void;
  agentIds: string[];
  onAgentIdsChange: (ids: string[]) => void;
  disabled?: boolean;
  projects?: EntitySelectItem[];
  agents?: EntitySelectItem[];
  className?: string;
  description?: string;
}

/**
 * Unified scope configuration component allowing selection of Global availability
 * or multi-entity scoping across both projects and agents simultaneously.
 *
 * @author Maruf Bepary
 */
export function ScopeConfigurator({
  projectIds,
  onProjectIdsChange,
  agentIds,
  onAgentIdsChange,
  disabled = false,
  projects: customProjects,
  agents: customAgents,
  className,
  description = "Control where this resource can be invoked.",
}: ScopeConfiguratorProps) {
  const storeProjects = useAppStore((state) => state.projects);
  const storeAgents = useAppStore((state) => state.agents);

  const projects = customProjects ?? storeProjects;
  const agents = customAgents ?? storeAgents;

  const hasSelections = projectIds.length > 0 || agentIds.length > 0;
  const [mode, setMode] = React.useState<"global" | "scoped">(
    hasSelections ? "scoped" : "global",
  );
  const prevHadSelectionsRef = React.useRef(hasSelections);

  // Sync mode when external selections change between empty and non-empty
  React.useEffect(() => {
    if (hasSelections) {
      setMode("scoped");
    } else if (prevHadSelectionsRef.current) {
      setMode("global");
    }
    prevHadSelectionsRef.current = hasSelections;
  }, [hasSelections]);

  const handleSelectMode = (newMode: "global" | "scoped") => {
    setMode(newMode);
    if (newMode === "global") {
      onProjectIdsChange([]);
      onAgentIdsChange([]);
    }
  };

  const handleRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (
      e.key === "ArrowRight" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowUp"
    ) {
      e.preventDefault();
      const nextMode = mode === "global" ? "scoped" : "global";
      handleSelectMode(nextMode);
      const sibling =
        e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
          '[role="radio"]',
        )[nextMode === "global" ? 0 : 1];
      sibling?.focus();
    }
  };

  return (
    <div className={cn("space-y-6", className)}>
      <div className="space-y-2">
        <p className="text-muted-foreground text-sm">{description}</p>
        <div
          role="radiogroup"
          aria-label="Scope Mode Selection"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "global"}
            tabIndex={mode === "global" ? 0 : -1}
            disabled={disabled}
            onClick={() => handleSelectMode("global")}
            onKeyDown={handleRadioKeyDown}
            className={cn(
              "group bg-card hover:bg-accent/40 relative flex cursor-pointer items-start gap-3 rounded-lg border p-4 text-left transition-all",
              mode === "global"
                ? "border-primary bg-primary/5 ring-primary shadow-xs ring-1"
                : "border-border hover:border-border/80",
              disabled && "pointer-events-none opacity-50",
            )}
          >
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors",
                mode === "global"
                  ? "border-primary/20 bg-primary/10 text-primary"
                  : "border-border bg-muted/50 text-muted-foreground group-hover:text-foreground",
              )}
            >
              <Globe className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "text-sm leading-none font-medium",
                  mode === "global" ? "text-primary" : "text-card-foreground",
                )}
              >
                Global
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                Available across all chats and workspaces.
              </p>
            </div>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={mode === "scoped"}
            tabIndex={mode === "scoped" ? 0 : -1}
            disabled={disabled}
            onClick={() => handleSelectMode("scoped")}
            onKeyDown={handleRadioKeyDown}
            className={cn(
              "group bg-card hover:bg-accent/40 relative flex cursor-pointer items-start gap-3 rounded-lg border p-4 text-left transition-all",
              mode === "scoped"
                ? "border-primary bg-primary/5 ring-primary shadow-xs ring-1"
                : "border-border hover:border-border/80",
              disabled && "pointer-events-none opacity-50",
            )}
          >
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors",
                mode === "scoped"
                  ? "border-primary/20 bg-primary/10 text-primary"
                  : "border-border bg-muted/50 text-muted-foreground group-hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p
                  className={cn(
                    "text-sm leading-none font-medium",
                    mode === "scoped" ? "text-primary" : "text-card-foreground",
                  )}
                >
                  Scoped
                </p>
                {hasSelections && (
                  <Badge
                    variant="secondary"
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {projectIds.length + agentIds.length} active
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground mt-1 text-xs">
                Restricted to specific projects and/or agents.
              </p>
            </div>
          </button>
        </div>
      </div>

      {mode === "scoped" && (
        <div className="bg-card/40 animate-in fade-in-50 space-y-5 rounded-lg border p-4 duration-200">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen className="text-muted-foreground h-4 w-4" />
                <span className="text-sm font-medium">Projects</span>
              </div>
              {projectIds.length > 0 && (
                <span className="text-muted-foreground text-xs">
                  {projectIds.length} selected
                </span>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              Select projects where this can be invoked.
            </p>
            <EntityMultiSelect
              items={projects}
              selectedIds={projectIds}
              onChange={onProjectIdsChange}
              placeholder="Select projects..."
              searchPlaceholder="Search projects..."
              emptyMessage="No projects available."
              disabled={disabled}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="text-muted-foreground h-4 w-4" />
                <span className="text-sm font-medium">Agents</span>
              </div>
              {agentIds.length > 0 && (
                <span className="text-muted-foreground text-xs">
                  {agentIds.length} selected
                </span>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              Select agents where this can be invoked.
            </p>
            <EntityMultiSelect
              items={agents}
              selectedIds={agentIds}
              onChange={onAgentIdsChange}
              placeholder="Select agents..."
              searchPlaceholder="Search agents..."
              emptyMessage="No agents available."
              disabled={disabled}
            />
          </div>

          {!hasSelections && (
            <p className="text-xs text-amber-600 dark:text-amber-500">
              Tip: Select at least one project or agent above, or switch to
              Global to make it available everywhere.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
