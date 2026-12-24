import type { z } from "zod";
import type { initiateMcpOAuthSchema } from "@/schemas/providers/initiate-mcp-oauth";

export type InitiateMcpOAuthResult = {
  authorizationUrl?: string;
  alreadyAuthorized?: boolean;
};

export type InitiateMcpOAuthInput = z.infer<typeof initiateMcpOAuthSchema>;
