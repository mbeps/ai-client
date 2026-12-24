"use client";

import { FileText } from "lucide-react";
import { McpItemList } from "@/components/mcp/mcp-item-list";
import { Badge } from "@/components/ui/badge";
import type { DiscoveryResult } from "@/types/components/mcp/mcp-item-list";
import type { ResourceListProps } from "@/types/components/mcp/resource-list";
import type { DiscoveredResource } from "@/types/mcp/discovered-resource";

/**
 * Performs fetch resources.
 *
 * @param result - Target result
 * @returns The resolved result
 * @author Maruf Bepary
 */
function fetchResources(result: DiscoveryResult): DiscoveredResource[] {
  return result.resources;
}

/**
 * Retrieves resource key.
 *
 * @param res - HTTP response
 * @returns The resolved result
 * @author Maruf Bepary
 */
function getResourceKey(res: DiscoveredResource): string {
  return res.uri;
}

/**
 * Retrieves resource label.
 *
 * @param res - HTTP response
 * @returns The resolved result
 * @author Maruf Bepary
 */
function getResourceLabel(res: DiscoveredResource): string {
  return res.name;
}

/**
 * Performs render resource content.
 *
 * @param res - HTTP response
 * @returns The resolved result
 * @author Maruf Bepary
 */
function renderResourceContent(res: DiscoveredResource) {
  return (
    <>
      <div className="space-y-1">
        <h4 className="text-muted-foreground text-xs font-semibold">URI</h4>
        <code className="bg-muted rounded p-1 text-xs break-all">
          {res.uri}
        </code>
      </div>

      {res.description && (
        <div className="space-y-1">
          <h4 className="text-muted-foreground text-xs font-semibold">
            Description
          </h4>
          <p className="text-foreground/80 text-sm leading-relaxed">
            {res.description}
          </p>
        </div>
      )}

      {res.mimeType && (
        <div className="space-y-1">
          <h4 className="text-muted-foreground text-xs font-semibold">
            MIME Type
          </h4>
          <Badge variant="outline" className="text-[10px]">
            {res.mimeType}
          </Badge>
        </div>
      )}
    </>
  );
}

/**
 * Displays resources discovered from an MCP server in an expandable accordion.
 * Auto-fetches resources on mount; supports manual refresh. Shows URI, description, and MIME type per resource.
 * Handles loading, error, and empty states gracefully with retry capability.
 *
 * @param props - Component props
 * @param props.server - MCP server to discover resources from; discovery is keyed by server.id
 * @see {@link ToolList} for displaying server tools
 * @see {@link ServerCard} for server overview
 * @see {@link McpItemList} for generic item list implementation
 * @author Maruf Bepary
 */
export function ResourceList({ server }: ResourceListProps) {
  return (
    <McpItemList<DiscoveredResource>
      server={server}
      icon={FileText}
      fetchItems={fetchResources}
      getItemKey={getResourceKey}
      getItemLabel={getResourceLabel}
      itemKind="resource"
      emptyMessage="No resources discovered from this server."
      renderContent={renderResourceContent}
    />
  );
}
