export const CREATE_UPDATE_ACTIONS = ["create", "update"] as const;
export const SKILL_ACTIONS = [
  "create",
  "update",
  "write_file",
  "delete_file",
] as const;
export const INSPECT_ACTIONS = ["list", "get"] as const;
export const SKILL_MODES = ["dynamic", "none", "specific"] as const;
export const PROMPT_MODES = ["all", "none", "specific"] as const;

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
