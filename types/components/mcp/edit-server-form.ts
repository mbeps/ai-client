import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Props for EditServerForm component.
 *
 * @interface EditServerFormProps
 */
export interface EditServerFormProps {
  /**
   * The MCP server configuration to edit.
   */
  server: McpServer;
}
