import type { EntitySelectItem } from "@/types/components/shared/entity-multi-select";

/** Props for configuring project and agent scoping on a resource. */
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
