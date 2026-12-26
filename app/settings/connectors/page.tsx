"use client";

import { Plug, Plus } from "lucide-react";
import Link from "next/link";
import { ServerCard } from "@/components/mcp/server-card";
import { useMcpOAuthCallbackToast } from "@/components/mcp/use-mcp-oauth-callback-toast";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { sortByName } from "@/lib/sort-by-name";
import { useAppStore } from "@/lib/store/use-app-store";

/**
 * Connectors (MCP servers) listing page — client component displaying all configured MCP servers.
 * Features: searchable grid of MCP server cards, add new server configuration, discover community tools.
 * MCP servers provide external tools and resources that can be used in chat interactions.
 * Displays servers in alphabetical order by name to prevent layout jumping when toggled or updated.
 *
 * @author Maruf Bepary
 */
export default function ConnectorsPage() {
  const mcpServers = useAppStore((state) => state.mcpServers);
  const loadMcpServers = useAppStore((state) => state.loadMcpServers);
  useMcpOAuthCallbackToast(ROUTES.SETTINGS.CONNECTORS.path);

  return (
    <ResourceListPage
      icon={<Plug className="text-primary h-8 w-8" />}
      title="Connectors"
      description="Manage MCP servers and the tools they expose."
      items={mcpServers}
      columns={2}
      renderCard={(server) => <ServerCard server={server} />}
      emptyStateMessage="No MCP servers yet. Add one to connect external tools to your chats."
      searchPlaceholder="Search servers..."
      action={
        <Button asChild className="w-full gap-2 md:w-auto">
          <Link href={ROUTES.SETTINGS.CONNECTORS.new}>
            <Plus className="h-4 w-4" />
            Add Server
          </Link>
        </Button>
      }
      filterFn={(s, q) => s.name.toLowerCase().includes(q.toLowerCase())}
      sortFn={sortByName}
      onMount={loadMcpServers}
    />
  );
}
