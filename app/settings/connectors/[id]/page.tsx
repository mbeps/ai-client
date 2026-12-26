"use client";

import {
  CheckCircle2,
  ChevronLeft,
  CircleSlash,
  FileText,
  Globe,
  Server,
  Settings,
  Shield,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { notFound, useParams, useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { toggleMcpServer } from "@/actions/mcp-servers/toggle-mcp-server";
import { toggleMcpServerAlwaysOn } from "@/actions/mcp-servers/toggle-mcp-server-always-on";
import { EditServerForm } from "@/components/mcp/edit-server-form";
import { ResourceList } from "@/components/mcp/resource-list";
import { ServerSettings } from "@/components/mcp/server-settings";
import { ServerSharingTab } from "@/components/mcp/server-sharing-tab";
import { ToolList } from "@/components/mcp/tool-list";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { useAppStore } from "@/lib/store/use-app-store";

/**
 * MCP server detail page — client component for configuring and managing a single MCP server.
 * Route parameter: `[id]` — Unique MCP server identifier.
 * Features: view server configuration, list available tools and resources, toggle server enabled state,
 * edit server settings, view resource descriptions. Shows 404 if server not found.
 *
 * @author Maruf Bepary
 * @see ToolsPage for parent MCP servers list
 */
export default function McpServerPage() {
  const params = useParams();
  const router = useRouter();
  const serverId = params.id as string;
  if (serverId === "new") notFound();

  const mcpServers = useAppStore((state) => state.mcpServers);
  const server = mcpServers.find((s) => s.id === serverId);
  const loadMcpServers = useAppStore((state) => state.loadMcpServers);

  const isWaitingForRefresh = useEntityDetailRefresh({
    id: serverId,
    hasEntity: Boolean(server),
    isHydrating: false,
    refresh: loadMcpServers,
  });

  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsString.withDefault("tools").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const [isToggling, setIsToggling] = useState(false);
  const isTogglingRef = useRef(false);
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
    const basePath = ROUTES.SETTINGS.CONNECTORS.detail(serverId);
    router.replace(nextSearch ? `${basePath}?${nextSearch}` : basePath, {
      scroll: false,
    });
  }, [router, serverId]);

  if (!server) {
    if (isWaitingForRefresh) {
      return <EntityDetailSkeleton />;
    }
    notFound();
  }

  const resolvedTab =
    server.isInstalled && activeTab === "sharing" ? "tools" : activeTab;

  const handleToggle = async () => {
    if (isTogglingRef.current) return;
    isTogglingRef.current = true;
    setIsToggling(true);
    try {
      const res = await toggleMcpServer(server.id);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to toggle server state");
        return;
      }
      await loadMcpServers();
      toast.success(
        `${server.name} ${!server.enabled ? "enabled" : "disabled"}`,
      );
      router.refresh();
    } catch (_error) {
      toast.error("Failed to toggle server state");
    } finally {
      isTogglingRef.current = false;
      setIsToggling(false);
    }
  };

  const handleToggleAlwaysOn = async () => {
    if (isTogglingRef.current) return;
    isTogglingRef.current = true;
    setIsToggling(true);
    try {
      const res = await toggleMcpServerAlwaysOn(server.id);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to update always-on setting");
        return;
      }
      await loadMcpServers();
      toast.success(
        `${server.name} ${!server.alwaysOn ? "set to always on" : "removed from always on"}`,
      );
      router.refresh();
    } catch (_error) {
      toast.error("Failed to update always-on setting");
    } finally {
      isTogglingRef.current = false;
      setIsToggling(false);
    }
  };

  return (
    <PageContainer variant="default">
      <Button
        variant="ghost"
        size="sm"
        asChild
        className="text-muted-foreground hover:text-foreground mb-4 -ml-2 transition-colors"
      >
        <Link href={ROUTES.SETTINGS.CONNECTORS.path}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          Back to Connectors
        </Link>
      </Button>

      <PageHeader
        icon={<Server className="text-primary h-8 w-8" />}
        title={server.name}
        description="HTTP MCP server"
        action={
          <div className="flex items-center gap-4">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-2"
                    onClick={handleToggleAlwaysOn}
                    disabled={!server.enabled || isToggling}
                    aria-label={
                      server.alwaysOn
                        ? "Remove connector from always on"
                        : "Set connector always on"
                    }
                    aria-pressed={Boolean(server.alwaysOn)}
                  >
                    {server.alwaysOn ? (
                      <CheckCircle2 className="size-4 text-emerald-500" />
                    ) : (
                      <CircleSlash className="size-4 text-amber-500" />
                    )}
                    {server.alwaysOn ? "Always on" : "Not always on"}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {!server.enabled
                  ? "Enable server first to make it always on"
                  : server.alwaysOn
                    ? "Remove from default chat connectors"
                    : "Enable by default in new chats"}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={handleToggle}
                  disabled={isToggling}
                  aria-label={
                    server.enabled ? "Disable connector" : "Enable connector"
                  }
                  aria-pressed={server.enabled}
                >
                  {server.enabled ? (
                    <CheckCircle2 className="size-4 text-emerald-500" />
                  ) : (
                    <CircleSlash className="size-4 text-amber-500" />
                  )}
                  {server.enabled ? "Enabled" : "Disabled"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {server.enabled ? "Disable server" : "Enable server"}
              </TooltipContent>
            </Tooltip>
          </div>
        }
      />

      <SidebarTabs
        value={resolvedTab}
        onValueChange={setActiveTab}
        className="w-full"
      >
        <SidebarTabsList
          items={[
            {
              value: "tools",
              label: "Tools",
              icon: <Wrench className="mr-2 h-4 w-4" />,
            },
            {
              value: "resources",
              label: "Resources",
              icon: <FileText className="mr-2 h-4 w-4" />,
            },
            {
              value: "config",
              label: "Configuration",
              icon: <Settings className="mr-2 h-4 w-4" />,
            },
            ...(!server.isInstalled
              ? [
                  {
                    value: "sharing",
                    label: "Sharing",
                    icon: <Globe className="mr-2 h-4 w-4" />,
                  },
                ]
              : []),
            {
              value: "settings",
              label: "Danger Zone",
              icon: <Shield className="mr-2 h-4 w-4" />,
            },
          ]}
        />

        <SidebarTabsContent value="tools">
          <ToolList server={server} />
        </SidebarTabsContent>

        <SidebarTabsContent value="resources">
          <ResourceList server={server} />
        </SidebarTabsContent>

        <SidebarTabsContent value="config">
          <EditServerForm server={server} />
        </SidebarTabsContent>

        {!server.isInstalled && (
          <SidebarTabsContent value="sharing">
            <ServerSharingTab serverId={server.id} />
          </SidebarTabsContent>
        )}

        <SidebarTabsContent value="settings">
          <ServerSettings serverId={server.id} />
        </SidebarTabsContent>
      </SidebarTabs>
    </PageContainer>
  );
}
