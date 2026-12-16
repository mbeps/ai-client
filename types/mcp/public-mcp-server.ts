import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Represents a publicly shared MCP server.
 * This is a credential-stripped variant of the base McpServer type.
 * For HTTP servers, headers and OAuth client credentials are removed.
 * Users can use these servers in their own chats, but cannot view/edit the underlying credentials.
 * Enables community sharing of tools without exposing sensitive authentication data.
 *
 * @see {@link types/mcp/mcp-server.ts} for the full McpServer type
 * @author Maruf Bepary
 */
export type PublicMcpServer = Omit<
  McpServer,
  | "headers"
  | "oauthClientId"
  | "oauthClientSecret"
  | "autoApprovedTools"
  | "blockedTools"
> & {
  /** The id of the user who owns/shares this server */
  userId: string;
  /** Always true for this variant */
  isPublic: true;
};
