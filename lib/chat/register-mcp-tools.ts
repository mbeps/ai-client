import type { ToolSet } from "ai";
import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import { getLogger } from "@/lib/logger";
import { getMcpTools } from "@/lib/mcp/get-mcp-tools";
import { sanitiseToolNames } from "@/lib/mcp/sanitise-tool-names";

const log = getLogger(["app", "chat", "tools"]);

/**
 * MCP server parameter type for tool registration.
 * @author Maruf Bepary
 */
type McpServerParam = Parameters<typeof getMcpTools>[0][number];

/**
 * Registers external MCP tools for the provided scoped servers.
 * Filters MCP tools by selectedTools list if provided.
 * Handles failures gracefully, logging warnings but continuing with available tools.
 * Registers a cleanup function to disconnect MCP servers after streaming completes.
 *
 * @param scopedServers - MCP servers available for this chat
 * @param selectedTools - Optional list of tool IDs to include (e.g., "server:tool:name")
 * @returns Object with mcpTools dict, toolSourceMap (tool -> server name), and cleanup function
 * @see {@link lib/chat/build-system-prompt.ts} for system prompt setup
 * @author Maruf Bepary
 */
export async function registerMcpTools(
  scopedServers: McpServerParam[],
  selectedTools?: string[],
): Promise<{
  mcpTools: ToolSet;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
  mcpCleanup: () => Promise<void>;
}> {
  if (scopedServers.length === 0) {
    return {
      mcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      mcpCleanup: async () => {},
    };
  }

  try {
    const result = await getMcpTools(scopedServers, selectedTools);
    const sanitised = sanitiseToolNames(
      result.tools,
      result.toolSourceMap,
      result.toolServerIdMap,
      INTERNAL_TOOL_NAMES,
    );
    return {
      mcpTools: sanitised.tools,
      toolSourceMap: sanitised.toolSourceMap,
      toolServerIdMap: sanitised.toolServerIdMap,
      toolRawNameMap: sanitised.toolRawNameMap,
      mcpCleanup: result.cleanup,
    };
  } catch (error) {
    log.warn("Failed to load MCP tools: {error}", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      mcpTools: {},
      toolSourceMap: {},
      toolServerIdMap: {},
      toolRawNameMap: {},
      mcpCleanup: async () => {},
    };
  }
}
