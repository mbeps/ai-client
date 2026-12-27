import { PICKER_INTERNAL_TOOLS } from "@/config/tools";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";

/**
 * Returns the badge count for selected tools when it can be computed accurately without
 * fetching MCP tool catalogs, or `null` when enabled MCP servers have unverified selections.
 */
export function resolveBadgeToolCount(params: {
  selectedTools: Set<string>;
  servers: readonly (McpServer | PublicMcpServer)[];
  excludedInternalToolIds?: readonly string[];
}): number | null {
  const { selectedTools, servers, excludedInternalToolIds } = params;
  if (selectedTools.size === 0) return 0;

  const availableInternal = excludedInternalToolIds?.length
    ? PICKER_INTERNAL_TOOLS.filter(
        (tool) => !excludedInternalToolIds.includes(tool.id),
      )
    : PICKER_INTERNAL_TOOLS;

  const validInternalCount = availableInternal.filter((tool) =>
    selectedTools.has(`internal:tool:${tool.toolName}`),
  ).length;

  const enabledServerIds = new Set(
    servers.filter((server) => server.enabled).map((server) => server.id),
  );

  for (const id of selectedTools) {
    if (id.startsWith("internal:")) continue;
    const sep = id.indexOf(":tool:");
    if (sep > 0 && enabledServerIds.has(id.slice(0, sep))) {
      return null;
    }
  }

  return validInternalCount;
}
