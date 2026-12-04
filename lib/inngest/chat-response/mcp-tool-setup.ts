import type { ToolSet } from "ai";
import { registerMcpTools } from "@/lib/chat/register-mcp-tools";

function mergeSubagentMcpTools(
  parentMcpTools: ToolSet,
  parentToolSourceMap: Record<string, string>,
  parentToolServerIdMap: Record<string, string>,
  parentToolRawNameMap: Record<string, string>,
  subMcp: {
    mcpTools: ToolSet;
    toolSourceMap: Record<string, string>;
    toolServerIdMap?: Record<string, string>;
    toolRawNameMap?: Record<string, string>;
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
    const incomingRawName = subMcp.toolRawNameMap?.[name] ?? name;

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
 * Separately registers isolated MCP tools for linked subagents so subagent MCP tools
 * never leak into the parent orchestrator's active tool set.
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
  if (!isToolCallingModel) {
    const hasExternalServers =
      (Array.isArray(servers) ? servers.length : 0) > 0;
    return {
      mcpTools: {},
      subagentMcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      mcpCleanup: async () => {},
      hasExternalMcpTools: hasExternalServers,
    };
  }

  const {
    mcpTools,
    toolSourceMap,
    toolServerIdMap = {},
    toolRawNameMap = {},
    mcpCleanup,
  } = await registerMcpTools(
    servers as Parameters<typeof registerMcpTools>[0],
    selectedTools,
  );

  if (Array.isArray(subagentServers) && subagentServers.length > 0) {
    const subagentSelectedTools = Array.from(
      new Set(
        (linkedSubagents ?? [])
          .flatMap((a) => a.tools)
          .filter((t) => !t.startsWith("internal:tool:")),
      ),
    );
    if (subagentSelectedTools.length > 0) {
      const subMcp = await registerMcpTools(
        subagentServers as Parameters<typeof registerMcpTools>[0],
        subagentSelectedTools,
      );
      const {
        subagentMcpTools,
        mergedToolSourceMap,
        mergedToolServerIdMap,
        mergedToolRawNameMap,
      } = mergeSubagentMcpTools(
        mcpTools,
        toolSourceMap,
        toolServerIdMap,
        toolRawNameMap,
        subMcp,
      );
      return {
        mcpTools,
        subagentMcpTools,
        toolSourceMap: mergedToolSourceMap,
        toolServerIdMap: mergedToolServerIdMap,
        toolRawNameMap: mergedToolRawNameMap,
        mcpCleanup: async () => {
          await Promise.allSettled([mcpCleanup(), subMcp.mcpCleanup()]);
        },
        hasExternalMcpTools: Object.keys(mcpTools).length > 0,
      };
    }
  }

  return {
    mcpTools,
    subagentMcpTools: mcpTools,
    toolSourceMap,
    toolServerIdMap,
    toolRawNameMap,
    mcpCleanup,
    hasExternalMcpTools: Object.keys(mcpTools).length > 0,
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
