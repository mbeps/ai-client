"use client";

import { useRouter } from "next/navigation";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { ROUTES } from "@/config/routes";
import type { ResourceScope } from "@/types/sharing/resource-scope";

/**
 * Props for {@link WorkflowScopeFilter}.
 */
interface WorkflowScopeFilterProps {
  value: ResourceScope;
}

/**
 * URL-backed scope filter (`all | mine | shared`) for the server-rendered workflows page.
 */
export function WorkflowScopeFilter({ value }: WorkflowScopeFilterProps) {
  const router = useRouter();

  const handleChange = (next: ResourceScope) => {
    const url =
      next === "all"
        ? ROUTES.WORKFLOWS.AUTOMATIONS.path
        : `${ROUTES.WORKFLOWS.AUTOMATIONS.path}?scope=${next}`;
    router.replace(url);
  };

  return <ScopeFilterTabs value={value} onValueChange={handleChange} />;
}
