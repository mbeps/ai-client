"use client";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ResourceScope } from "@/types/sharing/resource-scope";

/**
 * Props for {@link ScopeFilterTabs}.
 */
interface ScopeFilterTabsProps {
  value: ResourceScope;
  onValueChange: (scope: ResourceScope) => void;
}

/**
 * Filter tabs toggling between all accessible resources, owned resources,
 * and resources shared with the current user.
 */
export function ScopeFilterTabs({
  value,
  onValueChange,
}: ScopeFilterTabsProps) {
  return (
    <Tabs
      className="max-md:max-w-full max-md:min-w-0"
      value={value}
      onValueChange={(next) => onValueChange(next as ResourceScope)}
    >
      <TabsList className="max-md:max-w-full max-md:justify-start max-md:overflow-x-auto">
        <TabsTrigger value="all">All</TabsTrigger>
        <TabsTrigger value="mine">Mine</TabsTrigger>
        <TabsTrigger value="shared">Shared with me</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
