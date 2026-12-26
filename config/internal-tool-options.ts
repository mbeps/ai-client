/**
 * Supported mutating actions for standard create/update internal tools.
 *
 * @author Maruf Bepary
 */
export const CREATE_UPDATE_ACTIONS = ["create", "update"] as const;

/**
 * Supported actions for the internal skill management tool.
 *
 * @author Maruf Bepary
 */
export const SKILL_ACTIONS = [
  "create",
  "update",
  "write_file",
  "delete_file",
] as const;
/**
 * Supported read-only actions for the internal resource inspection tool.
 *
 * @author Maruf Bepary
 */
export const INSPECT_ACTIONS = ["list", "get"] as const;

/**
 * Skill selection modes available when configuring an agent.
 *
 * @author Maruf Bepary
 */
export const SKILL_MODES = ["dynamic", "none", "specific"] as const;

/**
 * Prompt selection modes available when configuring an agent.
 *
 * @author Maruf Bepary
 */
export const PROMPT_MODES = ["all", "none", "specific"] as const;

/**
 * Entity types that can be listed or fetched via the internal inspection tool.
 *
 * @author Maruf Bepary
 */
export const INSPECTABLE_RESOURCES = [
  "skills",
  "projects",
  "agents",
  "prompts",
  "workflows",
  "memories",
  "models",
  "knowledgebases",
  "connectors",
] as const;
