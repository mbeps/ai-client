import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Props for ToolList component.
 *
 * @interface ToolListProps
 */
export interface ToolListProps {
  /**
   * The MCP server configuration to discover tools from.
   * Used to trigger discovery via server.id.
   */
  server: McpServer;
}
