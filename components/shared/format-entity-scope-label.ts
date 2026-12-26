/**
 * Minimal entity shape carrying an optional display name.
 */
interface NamedEntity {
  id: string;
  name: string;
}

/**
 * Minimal entity shape carrying optional scope ownership metadata.
 */
interface ScopedEntity {
  projectIds?: readonly string[] | null;
  agentIds?: readonly string[] | null;
}

/**
 * Builds the short scope badge text ("Global", "Project: X", "2 Agents", ...)
 * shared by prompt and skill cards.
 *
 * @param entity - Entity carrying optional project/agent scope id lists.
 * @param projects - Known projects used to resolve a single project's name.
 * @param agents - Known agents used to resolve a single agent's name.
 * @returns Human-readable scope label.
 */
export function formatEntityScopeLabel(
  entity: ScopedEntity,
  projects: readonly NamedEntity[],
  agents: readonly NamedEntity[],
): string {
  const projectIds = entity.projectIds ?? [];
  const agentIds = entity.agentIds ?? [];

  if (projectIds.length > 0 && agentIds.length > 0) {
    return `${projectIds.length} Proj, ${agentIds.length} Agent`;
  }
  if (projectIds.length === 1) {
    return `Project: ${projects.find((p) => p.id === projectIds[0])?.name || "Project"}`;
  }
  if (projectIds.length > 1) {
    return `${projectIds.length} Projects`;
  }
  if (agentIds.length === 1) {
    return `Agent: ${agents.find((a) => a.id === agentIds[0])?.name || "Agent"}`;
  }
  if (agentIds.length > 1) {
    return `${agentIds.length} Agents`;
  }
  return "Global";
}
