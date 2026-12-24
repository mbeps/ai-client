import type { z } from "zod";
import type { disconnectMcpOAuthSchema } from "@/schemas/providers/disconnect-mcp-oauth";

export type DisconnectMcpOAuthInput = z.infer<typeof disconnectMcpOAuthSchema>;
