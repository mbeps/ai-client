"use client";

import type { LucideIcon } from "lucide-react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import { EmptyState } from "@/components/empty-state";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Result type from MCP server discovery.
 * Contains all tools and resources discovered from an MCP server.
 *
 * @typedef DiscoveryResult
 */
type DiscoverActionResult = Awaited<ReturnType<typeof discoverMcpServerTools>>;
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
 * Generic component for rendering discovered MCP server items in an expandable accordion.
 * Automatically fetches items on mount and supports manual refresh via retry button.
 * Handles loading, error, and empty states gracefully with appropriate UI feedback.
 *
 * @template T - Item type (DiscoveredTool | DiscoveredResource)
 * @param props - Component props
 * @param props.server - MCP server to discover items from
 * @param props.icon - Lucide icon component to display in accordion headers
 * @param props.fetchItems - Function to extract items from DiscoveryResult
 * @param props.getItemKey - Function to extract unique key from item
 * @param props.getItemLabel - Function to extract display label from item
 * @param props.itemKind - Human-readable item kind for UI messages
 * @param props.emptyMessage - Message shown when no items are discovered
 * @param props.renderContent - Function to render item details in accordion body
 * @see {@link ToolList} for tool discovery example
 * @see {@link ResourceList} for resource discovery example
 * @author Maruf Bepary
 */
export function McpItemList<T>({
  server,
  icon: Icon,
  fetchItems,
  getItemKey,
  getItemLabel,
  itemKind,
  emptyMessage,
  renderContent,
  headerActions,
  renderItemActions,
}: McpItemListProps<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const discover = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await discoverMcpServerTools(server.id);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      if (!res.ok) {
        setError(res.error.message || `Failed to discover ${itemKind}s`);
        return;
      }
      setItems(fetchItems(res.value));
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setError(
        err instanceof Error ? err.message : `Failed to discover ${itemKind}s`,
      );
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [server.id, fetchItems, itemKind]);

  useEffect(() => {
    discover();
  }, [discover]);

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive/50">
        <CardContent className="flex items-center gap-3 pt-6">
          <AlertCircle className="text-destructive h-5 w-5 shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-medium">
              Failed to discover {itemKind}s
            </p>
            <p className="text-muted-foreground text-xs">{error}</p>
          </div>
          <Button variant="outline" size="sm" onClick={discover}>
            <RefreshCw className="mr-2 h-3 w-3" />
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (items.length === 0) {
    return <EmptyState message={emptyMessage} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1 max-md:flex-wrap max-md:gap-2">
        <div className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
          <Icon className="h-4 w-4" />
          <span>
            {items.length} {itemKind}
            {items.length !== 1 && "s"} available
          </span>
        </div>
        <div className="flex items-center gap-2 max-md:flex-wrap">
          {headerActions?.(items)}
          <Button variant="ghost" size="sm" onClick={discover} className="h-8">
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      <Card className="bg-background/50 overflow-hidden border-none shadow-none">
        <Accordion type="single" collapsible className="w-full">
          {items.map((item) => (
            <AccordionItem
              key={getItemKey(item)}
              value={getItemKey(item)}
              className="border-border/50 hover:bg-muted/30 @container border-b px-4 transition-colors last:border-0"
            >
              <div className="flex flex-col items-stretch justify-between gap-2 @min-[400px]:flex-row @min-[400px]:items-center">
                <div className="min-w-0 flex-1">
                  <AccordionTrigger className="pt-4 pb-1 hover:no-underline @min-[400px]:py-4">
                    <div className="flex min-w-0 items-center gap-3 text-left">
                      <div className="bg-primary/10 text-primary shrink-0 rounded-md p-2">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="font-mono text-sm font-semibold wrap-anywhere">
                          {getItemLabel(item)}
                        </p>
                      </div>
                    </div>
                  </AccordionTrigger>
                </div>
                {renderItemActions && (
                  <div className="min-w-0 pb-3 @min-[400px]:shrink-0 @min-[400px]:pb-0">
                    {renderItemActions(item, items)}
                  </div>
                )}
              </div>
              <AccordionContent className="pt-1 pb-4">
                <div className="space-y-4 wrap-anywhere md:pl-11">
                  {renderContent(item)}
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Card>
    </div>
  );
}
