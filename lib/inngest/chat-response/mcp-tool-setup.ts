import type { ToolSet } from "ai";
import type { registerMcpTools } from "@/lib/chat/register-mcp-tools";
import { registerMcpTools as connectMcpTools } from "@/lib/chat/register-mcp-tools";

type McpServerParam = Parameters<typeof registerMcpTools>[0][number];

interface ServerToolBundle {
  mcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap?: Record<string, string>;
  toolRawNameMap?: Record<string, string>;
  mcpCleanup: () => Promise<void>;
}

function isToolSelectedForServer(
  rawName: string,
  serverId: string,
  serverName: string,
  selectedTools?: string[],
): boolean {
  if (selectedTools === undefined) return true;
  return (
    selectedTools.includes(`${serverId}:tool:${rawName}`) ||
    selectedTools.includes(`${serverName}:tool:${rawName}`)
  );
}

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

function collectPartitionedTools(
  targetServers: McpServerParam[],
  bundleByServerId: Map<string, ServerToolBundle>,
  selectedTools?: string[],
): {
  mcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
} {
  const mcpTools: ToolSet = {};
  const toolSourceMap: Record<string, string> = {};
  const toolServerIdMap: Record<string, string> = {};
  const toolRawNameMap: Record<string, string> = {};

  for (const server of targetServers) {
    const bundle = bundleByServerId.get(server.id)!;

    for (const [name, toolDef] of Object.entries(bundle.mcpTools)) {
      const rawName = bundle.toolRawNameMap?.[name] ?? name;
      if (
        !isToolSelectedForServer(rawName, server.id, server.name, selectedTools)
      ) {
        continue;
      }
      if (name in mcpTools) continue;
      mcpTools[name] = toolDef;
      const sourceName = bundle.toolSourceMap[name];
      const sourceServerId = bundle.toolServerIdMap?.[name];
      if (sourceName) toolSourceMap[name] = sourceName;
      if (sourceServerId) toolServerIdMap[name] = sourceServerId;
      toolRawNameMap[name] = rawName;
    }
  }

  return { mcpTools, toolSourceMap, toolServerIdMap, toolRawNameMap };
}

function mergeSubagentMcpTools(
  parentMcpTools: ToolSet,
  parentToolSourceMap: Record<string, string>,
  parentToolServerIdMap: Record<string, string>,
  parentToolRawNameMap: Record<string, string>,
  subMcp: {
    mcpTools: ToolSet;
    toolSourceMap: Record<string, string>;
    toolServerIdMap?: Record<string, string>;
    toolRawNameMap: Record<string, string>;
  },
): {
  subagentMcpTools: ToolSet;
  mergedToolSourceMap: Record<string, string>;
  mergedToolServerIdMap: Record<string, string>;
  mergedToolRawNameMap: Record<string, string>;
} {
  const subagentMcpTools: ToolSet = { ...parentMcpTools };
  const mergedToolSourceMap: Record<string, string> = {
    ...parentToolSourceMap,
  };
  const mergedToolServerIdMap: Record<string, string> = {
    ...parentToolServerIdMap,
  };
  const mergedToolRawNameMap: Record<string, string> = {
    ...parentToolRawNameMap,
  };

  for (const [name, toolDef] of Object.entries(subMcp.mcpTools)) {
    const incomingServerId = subMcp.toolServerIdMap?.[name];
    const incomingServerName = subMcp.toolSourceMap[name];
    const incomingRawName = subMcp.toolRawNameMap[name];

    if (!(name in subagentMcpTools)) {
      subagentMcpTools[name] = toolDef;
      if (incomingServerName) mergedToolSourceMap[name] = incomingServerName;
      if (incomingServerId) mergedToolServerIdMap[name] = incomingServerId;
      mergedToolRawNameMap[name] = incomingRawName;
      continue;
    }

    const existingServerId = mergedToolServerIdMap[name];
    const existingServerName = mergedToolSourceMap[name];
    if (
      (incomingServerId && existingServerId === incomingServerId) ||
      (!incomingServerId &&
        incomingServerName &&
        existingServerName === incomingServerName)
    ) {
      continue;
    }

    let counter = 2;
    let finalName = `${name.slice(0, 62)}_${counter}`;
    while (finalName in subagentMcpTools) {
      counter++;
      const suffix = `_${counter}`;
      finalName = `${name.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`;
    }

    subagentMcpTools[finalName] = toolDef;
    if (incomingServerName) mergedToolSourceMap[finalName] = incomingServerName;
    if (incomingServerId) mergedToolServerIdMap[finalName] = incomingServerId;
    mergedToolRawNameMap[finalName] = incomingRawName;
  }

  return {
    subagentMcpTools,
    mergedToolSourceMap,
    mergedToolServerIdMap,
    mergedToolRawNameMap,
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

  const parentPartition = collectPartitionedTools(
    parentServers,
    bundleByServerId,
    selectedTools,
  );
  const mcpCleanup = async () => {
    await Promise.allSettled(bundles.map((b) => b.mcpCleanup()));
  };

  if (activeSubagentServers.length === 0) {
    return {
      ...parentPartition,
      subagentMcpTools: parentPartition.mcpTools,
      mcpCleanup,
      hasExternalMcpTools: Object.keys(parentPartition.mcpTools).length > 0,
    };
  }

  const subagentPartition = collectPartitionedTools(
    activeSubagentServers,
    bundleByServerId,
    subagentSelectedTools,
  );
  const {
    subagentMcpTools,
    mergedToolSourceMap,
    mergedToolServerIdMap,
    mergedToolRawNameMap,
  } = mergeSubagentMcpTools(
    parentPartition.mcpTools,
    parentPartition.toolSourceMap,
    parentPartition.toolServerIdMap,
    parentPartition.toolRawNameMap,
    subagentPartition,
  );

  return {
    mcpTools: parentPartition.mcpTools,
    subagentMcpTools,
    toolSourceMap: mergedToolSourceMap,
    toolServerIdMap: mergedToolServerIdMap,
    toolRawNameMap: mergedToolRawNameMap,
    mcpCleanup,
    hasExternalMcpTools: Object.keys(parentPartition.mcpTools).length > 0,
  };
}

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
