import type { ToolSet } from "ai";
import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import type { registerMcpTools } from "@/lib/chat/register-mcp-tools";
import { registerMcpTools as connectMcpTools } from "@/lib/chat/register-mcp-tools";
import {
  type SanitiseToolEntry,
  sanitiseToolEntries,
} from "@/lib/mcp/sanitise-tool-names";

/** Single MCP server configuration item passed to {@link registerMcpTools}. */
type McpServerParam = Parameters<typeof registerMcpTools>[0][number];

/** Partitioned MCP tool bundle collected for a single server. */
interface ServerToolBundle {
  mcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
  toolRawNameMap?: Record<string, string>;
  mcpCleanup: () => Promise<void>;
}

/** Returns `true` if `toolName` is permitted by the server's explicit tool selection list. */
function isToolSelectedForServer(
  rawName: string,
  serverId: string,
  serverName: string,
  selectedTools?: string[],
): boolean {
  if (selectedTools === undefined) return true;
  return (
    selectedTools.includes(`${serverId}:tool:*`) ||
    selectedTools.includes(`${serverName}:tool:*`) ||
    selectedTools.includes(`${serverId}:tool:${rawName}`) ||
    selectedTools.includes(`${serverName}:tool:${rawName}`)
  );
}

/** Resolves the effective list of selected tool names for an MCP server. */
function resolveServerSelectedTools(
  isParent: boolean,
  isSubagent: boolean,
  selectedTools: string[] | undefined,
  subagentSelectedTools: string[],
): string[] | undefined {
  if (isParent && selectedTools === undefined) return undefined;
  if (isParent && isSubagent && selectedTools !== undefined) {
    return Array.from(new Set([...selectedTools, ...subagentSelectedTools]));
  }
  if (isParent) return selectedTools;
  return subagentSelectedTools;
}

/** Collects unique eligible tool entries for a server layer without dropping name collisions. */
function collectEligibleEntries(
  targetServers: McpServerParam[],
  bundleByServerId: Map<string, ServerToolBundle>,
  selectedTools?: string[],
): SanitiseToolEntry<ToolSet[string]>[] {
  const entries: SanitiseToolEntry<ToolSet[string]>[] = [];
  const seenIdentity = new Set<string>();

  for (const server of targetServers) {
    const bundle = bundleByServerId.get(server.id)!;

    for (const [name, toolDef] of Object.entries(bundle.mcpTools)) {
      const rawName = bundle.toolRawNameMap?.[name] ?? name;
      if (
        !isToolSelectedForServer(rawName, server.id, server.name, selectedTools)
      ) {
        continue;
      }
      const sourceServerId = bundle.toolServerIdMap?.[name];
      const sourceName = bundle.toolSourceMap[name];
      const identityKey = `${sourceServerId ?? sourceName ?? server.id}\0${rawName}`;
      if (seenIdentity.has(identityKey)) continue;
      seenIdentity.add(identityKey);

      entries.push({
        serverId: sourceServerId,
        serverName: sourceName,
        rawName,
        tool: toolDef,
      });
    }
  }

  return entries;
}

/** Partitions registered MCP tools into main-agent and subagent tool maps via single-pass allocation. */
function partitionAllocatedTools(
  parentServers: McpServerParam[],
  subagentServers: McpServerParam[],
  bundleByServerId: Map<string, ServerToolBundle>,
  selectedTools: string[] | undefined,
  subagentSelectedTools: string[],
): {
  mcpTools: ToolSet;
  subagentMcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
} {
  const parentEntries = collectEligibleEntries(
    parentServers,
    bundleByServerId,
    selectedTools,
  );
  const subagentRawEntries =
    subagentServers.length > 0
      ? collectEligibleEntries(
          subagentServers,
          bundleByServerId,
          subagentSelectedTools,
        )
      : [];

  const identityOf = (e: SanitiseToolEntry<ToolSet[string]>) =>
    `${e.serverId ?? e.serverName ?? ""}\0${e.rawName}`;
  const parentIdentities = new Set(parentEntries.map(identityOf));
  const extraSubagentEntries = subagentRawEntries.filter(
    (e) => !parentIdentities.has(identityOf(e)),
  );

  const combined = sanitiseToolEntries(
    [...parentEntries, ...extraSubagentEntries],
    INTERNAL_TOOL_NAMES,
  );
  const allocatedKeys = Object.keys(combined.tools);

  const mcpTools: ToolSet = {};
  const subagentMcpTools: ToolSet = {};
  const toolSourceMap: Record<string, string> = {};
  const toolServerIdMap: Record<string, string> = {};
  const toolRawNameMap: Record<string, string> = {};

  for (let i = 0; i < allocatedKeys.length; i++) {
    const key = allocatedKeys[i];
    const isParent = i < parentEntries.length;

    if (isParent) {
      mcpTools[key] = combined.tools[key];
    }
    subagentMcpTools[key] = combined.tools[key];
    if (key in combined.toolSourceMap) {
      toolSourceMap[key] = combined.toolSourceMap[key];
    }
    if (key in combined.toolServerIdMap) {
      toolServerIdMap[key] = combined.toolServerIdMap[key];
    }
    toolRawNameMap[key] = combined.toolRawNameMap[key];
  }

  return {
    mcpTools,
    subagentMcpTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
  };
}

/**
 * Registers MCP tools when supported by the active model, or determines external server status.
 * Connects once per unique server ID across parent and subagent servers in parallel, then partitions
 * into `mcpTools` and `subagentMcpTools` so subagent-only tools never leak to the orchestrator.
 */
export async function setupChatMcpTools(
  isToolCallingModel: boolean,
  servers: unknown,
  selectedTools?: string[],
  subagentServers?: unknown,
  linkedSubagents?: readonly { tools: string[] }[],
): Promise<{
  mcpTools: ToolSet;
  subagentMcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
  mcpCleanup: () => Promise<void>;
  hasExternalMcpTools: boolean;
}> {
  const parentServers = Array.isArray(servers)
    ? (servers as McpServerParam[])
    : [];

  if (!isToolCallingModel) {
    return {
      mcpTools: {},
      subagentMcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      mcpCleanup: async () => {},
      hasExternalMcpTools: parentServers.length > 0,
    };
  }

  const subagentSelectedTools = Array.from(
    new Set(
      (linkedSubagents ?? [])
        .flatMap((a) => a.tools)
        .filter((t) => !t.startsWith("internal:tool:")),
    ),
  );
  const activeSubagentServers =
    Array.isArray(subagentServers) && subagentSelectedTools.length > 0
      ? (subagentServers as McpServerParam[])
      : [];

  const parentServerIds = new Set(parentServers.map((s) => s.id));
  const subagentServerIds = new Set(activeSubagentServers.map((s) => s.id));
  const uniqueServersById = new Map<string, McpServerParam>();
  for (const server of [...parentServers, ...activeSubagentServers]) {
    if (!uniqueServersById.has(server.id)) {
      uniqueServersById.set(server.id, server);
    }
  }
  const uniqueServers = Array.from(uniqueServersById.values());

  if (uniqueServers.length === 0) {
    return {
      mcpTools: {},
      subagentMcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      mcpCleanup: async () => {},
      hasExternalMcpTools: false,
    };
  }

  const bundles = await Promise.all(
    uniqueServers.map((server) =>
      connectMcpTools(
        [server],
        resolveServerSelectedTools(
          parentServerIds.has(server.id),
          subagentServerIds.has(server.id),
          selectedTools,
          subagentSelectedTools,
        ),
      ),
    ),
  );

  const bundleByServerId = new Map<string, ServerToolBundle>();
  uniqueServers.forEach((server, idx) => {
    bundleByServerId.set(server.id, bundles[idx]);
  });

  const mcpCleanup = async () => {
    await Promise.allSettled(bundles.map((b) => b.mcpCleanup()));
  };

  const partitioned = partitionAllocatedTools(
    parentServers,
    activeSubagentServers,
    bundleByServerId,
    selectedTools,
    subagentSelectedTools,
  );

  return {
    ...partitioned,
    mcpCleanup,
    hasExternalMcpTools: Object.keys(partitioned.mcpTools).length > 0,
  };
}
