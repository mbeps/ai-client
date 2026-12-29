"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/config/routes";
import type { ResourceScope } from "@/types/sharing/resource-scope";

/**
 * Props for {@link WorkflowScopeFilter}.
 */
interface WorkflowScopeFilterProps {
  value: ResourceScope;
  query?: string;
}

/**
 * Builds the workflow directory URL preserving non-default scope and search parameters.
 */
function buildWorkflowsUrl(scope: ResourceScope, query: string): string {
  const params = new URLSearchParams();
  if (scope !== "all") params.set("scope", scope);
  const trimmed = query.trim();
  if (trimmed) params.set("q", trimmed);
  const qs = params.toString();
  return qs
    ? `${ROUTES.WORKFLOWS.AUTOMATIONS.path}?${qs}`
    : ROUTES.WORKFLOWS.AUTOMATIONS.path;
}

/**
 * URL-backed search input and scope filter (`all | mine | shared`) for the server-rendered workflows page.
 */
export function WorkflowScopeFilter({
  value,
  query = "",
}: WorkflowScopeFilterProps) {
  const router = useRouter();
  const [searchValue, setSearchValue] = useState(query);
  const [scopeValue, setScopeValue] = useState<ResourceScope>(value);

  useEffect(() => {
    setSearchValue(query);
  }, [query]);

  useEffect(() => {
    setScopeValue(value);
  }, [value]);

  const handleScopeChange = (next: ResourceScope) => {
    setScopeValue(next);
    router.replace(buildWorkflowsUrl(next, searchValue));
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextQuery = e.target.value;
    setSearchValue(nextQuery);
    router.replace(buildWorkflowsUrl(scopeValue, nextQuery));
  };

  return (
    <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
      <div className="relative w-full sm:max-w-xs">
        <Search className="text-muted-foreground absolute top-2.5 left-2.5 h-4 w-4" />
        <Input
          type="search"
          aria-label="Search workflows"
          placeholder="Search workflows..."
          className="pl-9"
          value={searchValue}
          onChange={handleSearchChange}
        />
      </div>
      <ScopeFilterTabs value={scopeValue} onValueChange={handleScopeChange} />
    </div>
  );
}
