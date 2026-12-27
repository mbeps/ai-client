"use client";

import { BrainCircuit, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { SkillCard } from "@/components/skill/skill-card";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { sortByName } from "@/lib/sort-by-name";
import { useAppStore } from "@/lib/store/use-app-store";
import type { ResourceScope } from "@/types/sharing/resource-scope";

const SCOPE_FILTERS = ["all", "global", "project", "agent"] as const;
const OWNERSHIP_FILTERS = ["all", "mine", "shared"] as const;

/**
 * Agent Skills listing page.
 * Displays all user skills with search, scope filtering, enable/disable switches, and actions to create or upload skills.
 * Displays skills in alphabetical order by name to prevent layout jumping when toggled or updated.
 *
 * @author Maruf Bepary
 */
export default function SkillsPage() {
  const skills = useAppStore((state) => state.skills);
  const { isLoading } = useResourceHydration(["skills", "projects", "agents"]);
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
      icon={<BrainCircuit className="text-primary h-8 w-8" />}
      title="Agent Skills"
      description="Modular instructions and workflows that give AI models specialized domain capabilities."
      items={skills}
      columns={2}
      renderCard={(skill) => <SkillCard skill={skill} />}
      emptyStateMessage={
        ownershipFilter === "shared" &&
        scopeFilter === "all" &&
        !skills.some((s) => Boolean(s.access && s.access.role !== "owner"))
          ? "No skills have been shared with you yet."
          : "No skills configured yet. Create a skill or upload an Open Agent Skills package (.md or .zip)."
      }
      searchPlaceholder="Search skills by name, slug, description..."
      isLoading={isLoading && skills.length === 0}
      sortFn={sortByName}
      action={
        <div className="flex w-full items-center gap-2 md:w-auto">
          <Button
            variant="outline"
            asChild
            className="min-w-0 flex-1 gap-2 md:w-auto md:flex-none"
          >
            <Link href={`${ROUTES.SETTINGS.SKILLS.new}?tab=upload`}>
              <Upload className="h-4 w-4" />
              Upload Skill
            </Link>
          </Button>
          <Button
            asChild
            className="min-w-0 flex-1 gap-2 md:w-auto md:flex-none"
          >
            <Link href={`${ROUTES.SETTINGS.SKILLS.new}?tab=create`}>
              <Plus className="h-4 w-4" />
              New Skill
            </Link>
          </Button>
        </div>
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
      customFilterFn={(s) => {
        const isShared = Boolean(s.access && s.access.role !== "owner");
        if (ownershipFilter === "mine" && isShared) return false;
        if (ownershipFilter === "shared" && !isShared) return false;

        const agentIds = s.agentIds ?? [];
        const isGlobal =
          (!s.projectIds || s.projectIds.length === 0) && agentIds.length === 0;
        if (scopeFilter === "global") return isGlobal;
        if (scopeFilter === "project")
          return Boolean(s.projectIds && s.projectIds.length > 0);
        if (scopeFilter === "agent") return agentIds.length > 0;
        return true;
      }}
      filterFn={(s, q) =>
        s.name.toLowerCase().includes(q.toLowerCase()) ||
        s.displayName.toLowerCase().includes(q.toLowerCase()) ||
        s.description.toLowerCase().includes(q.toLowerCase()) ||
        s.content.toLowerCase().includes(q.toLowerCase())
      }
    />
  );
}
