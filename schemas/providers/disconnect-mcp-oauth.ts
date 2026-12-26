import { z } from "zod";

/**
 * Validation schema for disconnecting OAuth credentials from an MCP server.
 *
 * @author Maruf Bepary
 */
export const disconnectMcpOAuthSchema = z.object({
  serverId: z.string().min(1, "Server ID is required"),
});
