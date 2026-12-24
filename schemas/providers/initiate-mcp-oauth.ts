import { z } from "zod";

export const initiateMcpOAuthSchema = z.object({
  serverId: z
    .string()
    .min(1, "Server ID is required")
    .pipe(z.uuid("Invalid MCP server ID")),
});
