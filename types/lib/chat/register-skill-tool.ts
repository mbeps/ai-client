/**
 * Scope context used to constrain dynamic skill loading to active entity or global skills.
 *
 * @author Maruf Bepary
 */
export interface SkillToolScopeContext {
  projectId?: string | null;
  agentId?: string | null;
  trustedConfigSkillIds?: readonly string[];
}
