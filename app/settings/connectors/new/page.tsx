"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronLeft, Globe, Plus, Server, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { type Resolver, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createMcpServer } from "@/actions/mcp-servers/create-mcp-server";
import { PublicServerDiscovery } from "@/components/mcp/public-server-discovery";
import { ServerFormFields } from "@/components/mcp/server-form-fields";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { ROUTES } from "@/config/routes";
import { useAppStore } from "@/lib/store/use-app-store";
import { createMcpServerSchema } from "@/schemas/providers/mcp-server";
import type { CreateMcpServer } from "@/types/schemas/providers/mcp-server";

const DEFAULTS: CreateMcpServer = {
  name: "",
  url: "",
  authType: "none",
  headers: "",
  oauthClientId: "",
  oauthClientSecret: "",
  oauthScope: "",
  isPublic: false,
};

/**
 * Dedicated page for adding a new Model Context Protocol (MCP) server or discovering community tools.
 * Replaces the previous modal dialogs with a full-page, spacious layout.
 *
 * @author Maruf Bepary
 */
export default function NewMcpServerPage() {
  const router = useRouter();
  const loadMcpServers = useAppStore((state) => state.loadMcpServers);

  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsString.withDefault("manual").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const form = useForm<CreateMcpServer>({
    resolver: zodResolver(
      createMcpServerSchema as unknown as Parameters<typeof zodResolver>[0],
    ) as unknown as Resolver<CreateMcpServer>,
    defaultValues: DEFAULTS,
  });

  const { isSubmitting } = form.formState;

  /** Creates a new MCP server record, refreshes the store, and navigates back to connectors. */
  async function onSubmit(data: CreateMcpServer) {
    try {
      const res = await createMcpServer(data);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to add MCP server");
        return;
      }
      toast.success("MCP server added");
      await loadMcpServers();
      router.push(ROUTES.SETTINGS.CONNECTORS.path);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to add MCP server";
      toast.error(message);
    }
  }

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
        title="Add MCP Server"
        description="Connect a Model Context Protocol server or discover community-shared tools."
      />

      <SidebarTabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="mt-6 w-full"
      >
        <SidebarTabsList
          items={[
            {
              value: "manual",
              label: "Manual Configuration",
              icon: <Plus className="mr-2 h-4 w-4" />,
            },
            {
              value: "discover",
              label: "Public Tools",
              icon: <Globe className="mr-2 h-4 w-4" />,
            },
          ]}
        />

        <SidebarTabsContent value="manual" className="space-y-6">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">Server Configuration</h3>
            <p className="text-muted-foreground text-sm">
              Configure connection parameters and custom authentication headers
              for an HTTP MCP endpoint.
            </p>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <ServerFormFields form={form} />

              <div className="flex items-center gap-3 pt-2">
                <Button variant="outline" asChild>
                  <Link href={ROUTES.SETTINGS.CONNECTORS.path}>
                    <X className="mr-2 h-4 w-4" />
                    Cancel
                  </Link>
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  <LoadingSwap isLoading={isSubmitting}>
                    <div className="flex items-center">
                      <Plus className="mr-2 h-4 w-4" />
                      Add Server
                    </div>
                  </LoadingSwap>
                </Button>
              </div>
            </form>
          </Form>
        </SidebarTabsContent>

        <SidebarTabsContent value="discover" className="space-y-6">
          <PublicServerDiscovery
            onSuccess={() => {
              router.push(ROUTES.SETTINGS.CONNECTORS.path);
            }}
          />
        </SidebarTabsContent>
      </SidebarTabs>
    </PageContainer>
  );
}
