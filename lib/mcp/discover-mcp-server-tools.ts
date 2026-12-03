"use server";

import { requireSession } from "@/lib/auth/require-session";
import { discoverToolsAndResources } from "@/lib/mcp/discover-tools-and-resources";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { DiscoveredResource } from "@/types/mcp/discovered-resource";
import type { DiscoveredTool } from "@/types/mcp/discovered-tool";

/**
 * Discovers available tools, resources, and prompts exposed by an MCP server.
 * Fetches the server configuration from the database and connects to it to retrieve tool metadata.
 *
 * @param serverId - UUID of the MCP server to discover tools for; must be owned by the authenticated user OR be public.
 * @returns Object with arrays of discovered tools, resources, and prompts.
 * @throws Error if session is not authenticated (requireSession call fails).
 * @throws Error if server does not exist or user does not own it and it is not public (returns "Not Found").
 * @throws Error if MCP server connection fails (network error, invalid configuration, timeout).
 * @throws Error if tool discovery protocol returns invalid or unexpected data.
 * @see getMcpTools for usage in chat streaming pipeline.
 */
export async function discoverMcpServerTools(serverId: string): Promise<{
  tools: DiscoveredTool[];
  resources: DiscoveredResource[];
  prompts: DiscoveredPrompt[];
}> {
  const session = await requireSession();

  const resolved = await resolveEffectiveMcpServerRow(
    serverId,
    session.user.id,
  );
  if (!resolved.ok) {
    if (resolved.reason === "disabled") {
      return { tools: [], resources: [], prompts: [] };
    }
    throw new Error("Not Found");
  }

  return discoverToolsAndResources(
    mcpServerRowToConfig(resolved.row, session.user.id),
  );
}
