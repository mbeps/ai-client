"use client";

import { Plug, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { ServerCard } from "@/components/mcp/server-card";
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
  const router = useRouter();
  const mcpServers = useAppStore((state) => state.mcpServers);
  const loadMcpServers = useAppStore((state) => state.loadMcpServers);
  const handledOAuthQueryRef = useRef<string | null>(null);

  useEffect(() => {
    const search = window.location.search;
    if (!search || handledOAuthQueryRef.current === search) return;
    const params = new URLSearchParams(search);
    const oauthStatus = params.get("oauth");
    const oauthError = params.get("error");
    const errorDescription = params.get("error_description");
    const ref = params.get("ref");
    if (!oauthStatus && !oauthError && !errorDescription && !ref) return;

    handledOAuthQueryRef.current = search;
    if (oauthStatus === "connected") {
      toast.success("OAuth 2.1 connected successfully!");
    } else if (oauthError) {
      const detail = errorDescription || oauthError;
      toast.error(
        `OAuth connection failed: ${detail}${ref ? ` (Ref: ${ref})` : ""}`,
      );
    }

    params.delete("oauth");
    params.delete("error");
    params.delete("error_description");
    params.delete("ref");
    const nextSearch = params.toString();
    const nextUrl = nextSearch
      ? `${ROUTES.SETTINGS.CONNECTORS.path}?${nextSearch}`
      : ROUTES.SETTINGS.CONNECTORS.path;
    router.replace(nextUrl, { scroll: false });
  }, [router]);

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
