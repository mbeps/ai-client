"use client";

import { Bot, Plus } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { AgentCard } from "@/components/agent/agent-card";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Agent } from "@/types/agent/agent";
import type { ResourceScope } from "@/types/sharing/resource-scope";

const AGENT_FILTER_TABS = [
  "all",
  "my",
  "orchestrators",
  "leaf",
  "built-in",
] as const;

const SCOPE_OPTIONS = ["all", "mine", "shared"] as const;

/** Allowed role filter tab values on the agents listing page. */
type AgentFilterTab = (typeof AGENT_FILTER_TABS)[number];

/** Returns whether an agent matches the selected role filter tab. */
function matchesAgentFilter(agent: Agent, filter: AgentFilterTab): boolean {
  switch (filter) {
    case "my":
      return !agent.isBuiltIn;
    case "orchestrators":
      return (
        !agent.isBuiltIn &&
        (Boolean(agent.isOrchestrator) || agent.subagentIds.length > 0)
      );
    case "leaf":
      return (
        !agent.isBuiltIn &&
        !agent.isOrchestrator &&
        agent.subagentIds.length === 0
      );
    case "built-in":
      return Boolean(agent.isBuiltIn);
    default:
      return true;
  }
}

/**
 * Unified Agents listing page (/agents).
 * Displays custom user Agents and read-only Built-in System Agents with role filter tabs.
 */
export default function AgentsPage() {
  const agents = useAppStore((state) => state.agents);
  const { isLoading } = useResourceHydration(["agents"]);
  const [filterTab, setFilterTab] = useQueryState(
    "filter",
    parseAsStringLiteral(AGENT_FILTER_TABS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [scope, setScope] = useQueryState(
    "scope",
    parseAsStringLiteral(SCOPE_OPTIONS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const hasSharedAgents = agents.some((a) => Boolean(a.access));
  const emptyStateMessage =
    scope === "shared" && !hasSharedAgents && filterTab === "all"
      ? "No agents have been shared with you yet."
      : "No agents match the current filter.";

  return (
    <ResourceListPage
      icon={<Bot className="text-primary h-8 w-8" />}
      title="Agents"
      description="Unified AI personas for direct chats and delegated Layer-2 subagent tasks."
      items={agents}
      renderCard={(agent) => <AgentCard agent={agent} />}
      emptyStateMessage={emptyStateMessage}
      searchPlaceholder="Search agents..."
      isLoading={isLoading && agents.length === 0}
      extraFilters={
        <div className="flex flex-wrap items-center gap-2">
          <ScopeFilterTabs
            value={scope}
            onValueChange={(next: ResourceScope) => void setScope(next)}
          />
          <Tabs
            className="max-md:max-w-full max-md:min-w-0"
            value={filterTab}
            onValueChange={(v) => setFilterTab(v as AgentFilterTab)}
          >
            <TabsList className="max-md:h-auto max-md:max-w-full max-md:flex-wrap max-md:justify-start">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="my">My Agents</TabsTrigger>
              <TabsTrigger value="orchestrators">Orchestrators</TabsTrigger>
              <TabsTrigger value="leaf">Subagents</TabsTrigger>
              <TabsTrigger value="built-in">Built-in</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      }
      customFilterFn={(agent) => {
        const matchesScope =
          scope === "mine"
            ? !agent.access && !agent.isBuiltIn
            : scope === "shared"
              ? Boolean(agent.access)
              : true;
        return matchesScope && matchesAgentFilter(agent, filterTab);
      }}
      action={
        <Button asChild className="w-full md:w-auto">
          <Link href={ROUTES.AGENTS.new}>
            <Plus className="mr-2 h-4 w-4" />
            Create Agent
          </Link>
        </Button>
      }
      filterFn={(a, q) =>
        a.name.toLowerCase().includes(q.toLowerCase()) ||
        a.description.toLowerCase().includes(q.toLowerCase())
      }
    />
  );
}
