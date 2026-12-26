import { z } from "zod";

/**
 * Validation schema for initiating an OAuth authorization flow for an MCP server.
 *
 * @author Maruf Bepary
 */
export const initiateMcpOAuthSchema = z.object({
  serverId: z
    .string()
    .min(1, "Server ID is required")
    .pipe(z.uuid("Invalid MCP server ID")),
});
