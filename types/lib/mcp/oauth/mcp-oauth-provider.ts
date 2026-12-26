import type { db as defaultDb } from "@/drizzle/db";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

/** Configuration options for constructing an MCP OAuth client provider. */
export type McpOAuthProviderOptions = {
  server: McpServerConfig;
  userId?: string;
  db?: typeof defaultDb;
  onRedirect?: (authorizationUrl: URL) => void;
  initialStoredState?: string;
};
