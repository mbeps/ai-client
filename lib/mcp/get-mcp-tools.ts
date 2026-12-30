import type { ToolSet } from "ai";
import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import { getLogger } from "@/lib/logger";
import { connectServer } from "@/lib/mcp/connect-server";
import {
  type SanitiseToolEntry,
  sanitiseToolEntries,
} from "@/lib/mcp/sanitise-tool-names";
import type { McpConnection } from "@/types/mcp/mcp-connection";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

const log = getLogger(["app", "mcp", "tools"]);

/**
 * Determines whether a tool is selected for a given connection.
 *
 * @param toolName - Target tool name
 * @param serverId - Target server ID
 * @param serverName - Target server name
 * @param selectedTools - Optional selected tools list
 * @returns Whether tool is selected
 * @author Maruf Bepary
 */
function isToolSelectedForConnection(
  toolName: string,
  serverId: string,
  serverName: string,
  selectedTools?: string[],
): boolean {
  if (selectedTools === undefined) return true;
  return (
    selectedTools.includes(`${serverId}:tool:*`) ||
    selectedTools.includes(`${serverName}:tool:*`) ||
    selectedTools.includes(`${serverId}:tool:${toolName}`) ||
    selectedTools.includes(`${serverName}:tool:${toolName}`)
  );
}

/**
 * Collects successful connections and logs warnings for failed servers.
 *
 * @param servers - Target server configs
 * @param results - Connection settled results
 * @returns Array of successful connections
 * @author Maruf Bepary
 */
function collectConnectedServers(
  servers: McpServerConfig[],
  results: PromiseSettledResult<McpConnection>[],
): McpConnection[] {
  const connections: McpConnection[] = [];
  for (const [i, result] of results.entries()) {
    if (result.status === "fulfilled") {
      connections.push(result.value);
    } else {
      log.warn("Failed to connect to MCP server '{serverName}': {error}", {
        serverName: servers[i]?.name,
        error:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      });
    }
  }
  return connections;
}

/**
 * Collects unique eligible tools from all active server connections, preserving
 * server ID + raw name identity across collisions before sanitisation.
 */
function collectEligibleToolEntries(
  connections: McpConnection[],
  selectedTools?: string[],
  blockedByServerId?: Map<string, Set<string>>,
): SanitiseToolEntry<ToolSet[string]>[] {
  const entries: SanitiseToolEntry<ToolSet[string]>[] = [];
  const seenIdentity = new Set<string>();

  for (const conn of connections) {
    const blockedTools = blockedByServerId?.get(conn.serverId);
    for (const [name, tool] of Object.entries(conn.tools)) {
      if (blockedTools?.has("*") || blockedTools?.has(name)) {
        continue;
      }
      if (
        !isToolSelectedForConnection(
          name,
          conn.serverId,
          conn.serverName,
          selectedTools,
        )
      ) {
        continue;
      }

      const identityKey = `${conn.serverId}\0${name}`;
      if (seenIdentity.has(identityKey)) {
        continue;
      }
      seenIdentity.add(identityKey);

      entries.push({
        serverId: conn.serverId,
        serverName: conn.serverName,
        rawName: name,
        tool,
      });
    }
  }

  return entries;
}

/**
 * Connects to multiple MCP servers and merges their tools into a single registry.
 * Uses Promise.allSettled to handle connection failures gracefully—successful servers contribute tools,
 * failed servers are logged as warnings but do not block tool collection. Preserves colliding raw tool
 * names from different servers using deterministic numeric suffixes (`_2`, `_3`, ...).
 */
export async function getMcpTools(
  servers: McpServerConfig[],
  selectedTools?: string[],
): Promise<{
  tools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
  cleanup: () => Promise<void>;
}> {
  const results = await Promise.allSettled(
    servers.map((server) => connectServer(server)),
  );

  const blockedByServerId = new Map<string, Set<string>>();
  for (const server of servers) {
    if (server.blockedTools?.length) {
      blockedByServerId.set(server.id, new Set(server.blockedTools));
    }
  }

  const connections = collectConnectedServers(servers, results);
  const entries = collectEligibleToolEntries(
    connections,
    selectedTools,
    blockedByServerId,
  );
  const sanitised = sanitiseToolEntries(entries, INTERNAL_TOOL_NAMES);

  const cleanup = async () => {
    await Promise.allSettled(connections.map((c) => c.close()));
  };

  return {
    tools: sanitised.tools,
    toolSourceMap: sanitised.toolSourceMap,
    toolServerIdMap: sanitised.toolServerIdMap,
    toolRawNameMap: sanitised.toolRawNameMap,
    cleanup,
  };
}
