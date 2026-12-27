"use client";

import { Command, Plus } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { PromptCard } from "@/components/prompt/prompt-card";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { sortByTitle } from "@/lib/sort-by-name";
import { useAppStore } from "@/lib/store/use-app-store";
import type { ResourceScope } from "@/types/sharing/resource-scope";

const SCOPE_FILTERS = ["all", "global", "project", "agent"] as const;
const OWNERSHIP_FILTERS = ["all", "mine", "shared"] as const;

/**
 * Prompts listing page — client component displaying all user-defined prompt shortcuts.
 * Features: searchable grid of prompt cards (by title/shortcut/content), scope filtering, create new prompt.
 * Prompts are reusable slash-commands (e.g., `/shortcut`) that prepend content to AI calls.
 * Displays prompts in alphabetical order by title to maintain stable card placement during updates.
 *
 * @author Maruf Bepary
 */
export default function PromptsPage() {
  const prompts = useAppStore((state) => state.prompts);
  const { isLoading } = useResourceHydration(["prompts", "projects", "agents"]);
  const [scopeFilter, setScopeFilter] = useQueryState(
    "scope",
    parseAsStringLiteral(SCOPE_FILTERS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [ownershipFilter, setOwnershipFilter] = useQueryState(
    "ownership",
    parseAsStringLiteral(OWNERSHIP_FILTERS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  return (
    <ResourceListPage
      icon={<Command className="text-primary h-8 w-8" />}
      title="Prompts"
      description="Custom shortcuts for your frequently used instructions."
      items={prompts}
      columns={2}
      renderCard={(prompt) => <PromptCard prompt={prompt} />}
      emptyStateMessage={
        ownershipFilter === "shared" &&
        scopeFilter === "all" &&
        !prompts.some((p) => Boolean(p.access && p.access.role !== "owner"))
          ? "No prompts have been shared with you yet."
          : "No prompts yet. Create one to define a custom prompt shortcut."
      }
      searchPlaceholder="Search prompts..."
      isLoading={isLoading && prompts.length === 0}
      sortFn={sortByTitle}
      action={
        <Button asChild className="w-full md:w-auto">
          <Link href={ROUTES.SETTINGS.PROMPTS.new}>
            <Plus className="mr-2 h-4 w-4" />
            New Prompt
          </Link>
        </Button>
      }
      extraFilters={
        <div className="flex flex-wrap items-center gap-2">
          <ScopeFilterTabs
            value={ownershipFilter}
            onValueChange={(next: ResourceScope) => setOwnershipFilter(next)}
          />
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {SCOPE_FILTERS.map((s) => (
              <Button
                key={s}
                size="sm"
                variant={scopeFilter === s ? "default" : "outline"}
                className="h-8 text-xs capitalize"
                onClick={() => setScopeFilter(s)}
              >
                {s === "all"
                  ? "All"
                  : s === "global"
                    ? "Global"
                    : s === "project"
                      ? "Projects"
                      : "Agents"}
              </Button>
            ))}
          </div>
        </div>
      }
      customFilterFn={(p) => {
        const isShared = Boolean(p.access && p.access.role !== "owner");
        if (ownershipFilter === "mine" && isShared) return false;
        if (ownershipFilter === "shared" && !isShared) return false;

        const agentIds = p.agentIds ?? [];
        const isGlobal =
          (!p.projectIds || p.projectIds.length === 0) && agentIds.length === 0;
        if (scopeFilter === "global") return isGlobal;
        if (scopeFilter === "project")
          return Boolean(p.projectIds && p.projectIds.length > 0);
        if (scopeFilter === "agent") return agentIds.length > 0;
        return true;
      }}
      filterFn={(p, q) =>
        p.title.toLowerCase().includes(q.toLowerCase()) ||
        p.shortcut.toLowerCase().includes(q.toLowerCase()) ||
        p.content.toLowerCase().includes(q.toLowerCase())
      }
    />
  );
}
