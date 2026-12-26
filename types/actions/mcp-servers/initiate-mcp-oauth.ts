import type { z } from "zod";
import type { initiateMcpOAuthSchema } from "@/schemas/providers/initiate-mcp-oauth";

/** Result of initiating an MCP OAuth authorization flow. */
export type InitiateMcpOAuthResult = {
  authorizationUrl?: string;
  alreadyAuthorized?: boolean;
};

/** Validated input for initiating an MCP OAuth authorization flow. */
export type InitiateMcpOAuthInput = z.infer<typeof initiateMcpOAuthSchema>;
