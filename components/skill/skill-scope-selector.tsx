"use client";

import { ScopeConfigurator } from "@/components/shared/scope-configurator";

/**
 * Props for the SkillScopeSelector component.
 *
 * @author Maruf Bepary
 */
export interface SkillScopeSelectorProps {
  projectIds: string[];
  onProjectIdsChange: (ids: string[]) => void;
  agentIds: string[];
  onAgentIdsChange: (ids: string[]) => void;
  disabled?: boolean;
}

/**
 * Scope selector for configuring skill visibility and entity assignment across projects and agents.
 *
 * @author Maruf Bepary
 */
export function SkillScopeSelector({
  projectIds,
  onProjectIdsChange,
  agentIds,
  onAgentIdsChange,
  disabled = false,
}: SkillScopeSelectorProps) {
  return (
    <ScopeConfigurator
      projectIds={projectIds}
      onProjectIdsChange={onProjectIdsChange}
      agentIds={agentIds}
      onAgentIdsChange={onAgentIdsChange}
      disabled={disabled}
    />
  );
}
