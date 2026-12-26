import type { z } from "zod";
import type { disconnectMcpOAuthSchema } from "@/schemas/providers/disconnect-mcp-oauth";

/** Validated input for disconnecting OAuth credentials from an MCP server. */
export type DisconnectMcpOAuthInput = z.infer<typeof disconnectMcpOAuthSchema>;
