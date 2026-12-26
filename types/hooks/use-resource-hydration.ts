/**
 * Resource names eligible for lazy hydration into the central Zustand store.
 *
 * @author Maruf Bepary
 */
export type HydratableResource =
  | "projects"
  | "agents"
  | "prompts"
  | "skills"
  | "knowledgebases"
  | "mcpServers"
  | "publicMcpServers"
  | "workflows"
  | "mcpPrompts"
  | "userSettings"
  | "memories";
