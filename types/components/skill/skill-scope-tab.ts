/**
 * Props for the SkillScopeTab component.
 *
 * @author Maruf Bepary
 */
export interface SkillScopeTabProps {
  projectIds: string[];
  onProjectIdsChange: (ids: string[]) => void;
  agentIds: string[];
  onAgentIdsChange: (ids: string[]) => void;
  onSave: () => Promise<void> | void;
  isSaving: boolean;
}
