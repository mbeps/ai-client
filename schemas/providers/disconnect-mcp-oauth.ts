import { z } from "zod";

export const disconnectMcpOAuthSchema = z.object({
  serverId: z.string().min(1, "Server ID is required"),
});
