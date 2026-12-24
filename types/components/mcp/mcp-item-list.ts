import type { LucideIcon } from "lucide-react";
import type { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import type { McpServer } from "@/types/mcp/mcp-server";

export type DiscoveryResult = Extract<
  DiscoverActionResult,
  { ok: true }
>["value"];

/**
 * Props for McpItemList generic component.
 * Provides flexible rendering of MCP server items (tools or resources).
 *
 * @interface McpItemListProps
 * @template T - The item type being displayed (DiscoveredTool or DiscoveredResource)
 */
export interface McpItemListProps<T> {
  server: McpServer;
  icon: LucideIcon;
  fetchItems: (result: DiscoveryResult) => T[];
  getItemKey: (item: T) => string;
  getItemLabel: (item: T) => string;
  itemKind: string;
  emptyMessage: string;
  renderContent: (item: T) => React.ReactNode;
  headerActions?: (items: T[]) => React.ReactNode;
  renderItemActions?: (item: T, items: T[]) => React.ReactNode;
}

/**
 * Result type from MCP server discovery.
 * Contains all tools and resources discovered from an MCP server.
 *
 * @typedef DiscoveryResult
 */
export type DiscoverActionResult = Awaited<
  ReturnType<typeof discoverMcpServerTools>
>;
