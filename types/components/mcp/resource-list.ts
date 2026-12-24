import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Props for ResourceList component.
 *
 * @interface ResourceListProps
 */
export interface ResourceListProps {
  /**
   * The MCP server configuration to discover resources from.
   * Used to trigger discovery via server.id.
   */
  server: McpServer;
}
