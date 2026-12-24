import type { z } from "zod";
import type {
  createMcpServerSchema,
  mcpAuthTypeSchema,
  updateMcpServerSchema,
} from "@/schemas/providers/mcp-server";

export type McpAuthType = z.infer<typeof mcpAuthTypeSchema>;

/**
 * Input payload shape for creating a new Model Context Protocol (MCP) server integration.
 *
 * @author Maruf Bepary
 */
export type CreateMcpServer = z.infer<typeof createMcpServerSchema>;

/**
 * Input payload shape for updating an existing MCP server configuration.
 *
 * @author Maruf Bepary
 */
export type UpdateMcpServer = z.infer<typeof updateMcpServerSchema>;
