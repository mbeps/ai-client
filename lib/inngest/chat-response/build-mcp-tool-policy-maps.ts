/**
 * Builds per-server approval and block lists from parent and subagent MCP configs.
 * Later entries for a server replace earlier ones so subagent configuration stays authoritative.
 */
export function buildMcpToolPolicyMaps(
  servers:
    | Array<{
        id?: string;
        autoApprovedTools?: string[];
        blockedTools?: string[];
      }>
    | undefined,
  subagentServers:
    | Array<{
        id?: string;
        autoApprovedTools?: string[];
        blockedTools?: string[];
      }>
    | undefined,
): {
  autoApprovedMcpToolsByServer: Record<string, string[]>;
  blockedMcpToolsByServer: Record<string, string[]>;
} {
  const autoApprovedMcpToolsByServer: Record<string, string[]> = {};
  const blockedMcpToolsByServer: Record<string, string[]> = {};
  for (const server of [...(servers ?? []), ...(subagentServers ?? [])]) {
    if (!server.id) continue;
    if (Array.isArray(server.autoApprovedTools)) {
      autoApprovedMcpToolsByServer[server.id] = server.autoApprovedTools;
    }
    if (Array.isArray(server.blockedTools)) {
      blockedMcpToolsByServer[server.id] = server.blockedTools;
    }
  }
  return { autoApprovedMcpToolsByServer, blockedMcpToolsByServer };
}
