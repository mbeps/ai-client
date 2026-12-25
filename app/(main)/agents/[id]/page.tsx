"use client";

import {
  Bot,
  Info,
  MessageSquare,
  MessageSquarePlus,
  Shield,
  ShieldCheck,
  Users,
} from "lucide-react";
import { notFound, useParams, useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { deleteAgent } from "@/actions/agents/delete-agent";
import { listChats } from "@/actions/chats/list-chats";
import {
  AGENT_CONFIG_TABS,
  AgentConfigTabPanels,
} from "@/components/agent/agent-config-tabs";
import { useAgentEditor } from "@/components/agent/use-agent-editor";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import { EntityChatsTab } from "@/components/shared/entity-chats-tab";
import { EntityDetailHeader } from "@/components/shared/entity-detail-header";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { SharedResourceBanner } from "@/components/sharing/shared-resource-banner";
import { SharingPanel } from "@/components/sharing/sharing-panel";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getBuiltInAgentById } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import { useCreateChat } from "@/hooks/chat/use-create-chat";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { can } from "@/lib/permissions/can";
import { sortByUpdatedAt } from "@/lib/sort-by-updated-at";
import { useAppStore } from "@/lib/store/use-app-store";

/**
 * Loads chats once when the store is empty and returns this agent's chats
 * matching `searchQuery`, newest first.
 */
function useAgentChats(agentId: string, searchQuery: string) {
  const chats = useAppStore((state) => state.chats);
  const loadChats = useAppStore((state) => state.loadChats);

  useEffect(() => {
    if (Object.keys(useAppStore.getState().chats).length === 0) {
      listChats()
        .then((res) => {
          if (res.ok) loadChats(res.value, []);
        })
        .catch(() => {});
    }
  }, [loadChats]);

  return useMemo(() => {
    const q = searchQuery.toLowerCase();
    const list = Object.values(chats).filter(
      (c) => c.agentId === agentId && c.title.toLowerCase().includes(q),
    );
    return sortByUpdatedAt(list);
  }, [chats, agentId, searchQuery]);
}

/** Deletes the agent, syncs the store, and returns to the agents list. */
function useAgentDeletion(agentId: string) {
  const router = useRouter();
  const loadAgents = useAppStore((state) => state.loadAgents);
  const deleteAgentFromStore = useAppStore((state) => state.deleteAgent);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await deleteAgent(agentId);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete agent");
        return;
      }
      deleteAgentFromStore(agentId);
      await loadAgents();
      toast.success("Agent deleted");
      router.push(ROUTES.AGENTS.path);
    } catch {
      toast.error("Failed to delete agent");
    } finally {
      setDeleting(false);
    }
  };

  return { deleting, handleDelete };
}

/**
 * Agent detail & workspace page (/agents/[id]).
 * Supports both custom user Agents and read-only Built-in System Agents.
 */
export default function AgentDetailPage() {
  const params = useParams();
  const rawId = typeof params.id === "string" ? params.id : "";
  let agentId: string;
  try {
    agentId = decodeURIComponent(rawId);
  } catch {
    notFound();
  }
  if (agentId === "new") notFound();

  const router = useRouter();
  const agents = useAppStore((state) => state.agents);
  const mcpServers = useAppStore((state) => state.mcpServers);
  const skills = useAppStore((state) => state.skills);
  const loadAgents = useAppStore((state) => state.loadAgents);
  const createNewChat = useCreateChat();

  const { isLoading: hydrationLoading } = useResourceHydration([
    "agents",
    "mcpServers",
    "skills",
    "prompts",
  ]);

  const agent =
    agents.find((a) => a.id === agentId) ?? getBuiltInAgentById(agentId);
  const isWaitingForRefresh = useEntityDetailRefresh({
    id: agentId,
    hasEntity: Boolean(agent),
    isHydrating: hydrationLoading,
    refresh: loadAgents,
    resourceKey: "agents",
  });

  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("chats").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const [searchQuery, setSearchQuery] = useQueryState(
    "q",
    parseAsString.withDefault("").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const {
    form,
    setForm,
    saving,
    handleSaveDetails,
    handleSavePrompts,
    handleSaveTools,
    handleSaveKbs,
    handleSaveSkills,
    handleSaveSubagents,
    handleSaveGuardrails,
  } = useAgentEditor(agentId, agent);

  const filteredChats = useAgentChats(agentId, searchQuery);
  const { deleting, handleDelete } = useAgentDeletion(agentId);

  if (!agent) {
    if (hydrationLoading || isWaitingForRefresh) {
      return <EntityDetailSkeleton />;
    }
    notFound();
  }

  const isBuiltIn = Boolean(agent.isBuiltIn);
  const role = agent.access?.role ?? "owner";
  const isOwner = isBuiltIn ? false : role === "owner";
  const canUpdate = !isBuiltIn && can(role, "agent", "update");
  const canUse = isBuiltIn || can(role, "agent", "use");
  const isKbReader = agent.id === "builtin:kb-reader";
  const activeTab =
    !isOwner && (tab === "danger" || tab === "sharing") ? "chats" : tab;

  return (
    <PageContainer className="space-y-6">
      <EntityDetailHeader
        icon={
          isBuiltIn ? (
            <ShieldCheck className="text-primary h-7 w-7" />
          ) : (
            <Bot className="text-primary h-7 w-7" />
          )
        }
        title={agent.name}
        description={agent.description}
        action={
          !isKbReader && canUse ? (
            <Button
              onClick={() => createNewChat("New Chat", undefined, agent.id)}
            >
              <MessageSquarePlus className="mr-2 h-4 w-4" />
              New Chat
            </Button>
          ) : undefined
        }
      />

      {!isBuiltIn && !isOwner && agent.access && (
        <SharedResourceBanner
          kind="agent"
          id={agent.id}
          access={agent.access}
          onLeft={() => {
            void loadAgents();
            router.push(ROUTES.AGENTS.path);
          }}
        />
      )}

      {isBuiltIn && (
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>Built-in System Agent — Read-Only</AlertTitle>
          <AlertDescription>
            {isKbReader
              ? "This built-in agent is invoked automatically by search_knowledge_base and cannot be edited, deleted, or chatted with directly."
              : "Built-in system agents cannot be edited or deleted. You can chat with this agent directly or link it as a subagent."}
          </AlertDescription>
        </Alert>
      )}

      <SidebarTabs
        value={
          (isOwner
            ? [
                "chats",
                ...AGENT_CONFIG_TABS.map((t) => t.value),
                "sharing",
                "danger",
              ]
            : [
                "chats",
                ...AGENT_CONFIG_TABS.filter(
                  (t) =>
                    t.value !== "tools" &&
                    t.value !== "knowledgebases" &&
                    t.value !== "skills" &&
                    t.value !== "subagents",
                ).map((t) => t.value),
              ]
          ).includes(activeTab)
            ? activeTab
            : "chats"
        }
        onValueChange={setTab}
      >
        <SidebarTabsList
          items={[
            {
              value: "chats",
              label: "Chats",
              icon: <MessageSquare className="h-4 w-4" />,
            },
            ...(isOwner
              ? AGENT_CONFIG_TABS
              : AGENT_CONFIG_TABS.filter(
                  (t) =>
                    t.value !== "tools" &&
                    t.value !== "knowledgebases" &&
                    t.value !== "skills" &&
                    t.value !== "subagents",
                )),
            ...(isOwner
              ? [
                  {
                    value: "sharing",
                    label: "Sharing",
                    icon: <Users className="h-4 w-4" />,
                  },
                  {
                    value: "danger",
                    label: "Danger Zone",
                    icon: <Shield className="h-4 w-4" />,
                    className: "text-destructive",
                  },
                ]
              : []),
          ]}
        />

        <SidebarTabsContent value="chats">
          <EntityChatsTab
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            filteredChats={filteredChats}
            emptyMessage="No chats with this agent yet."
          />
        </SidebarTabsContent>

        <AgentConfigTabPanels
          agentId={agent.id}
          usedByCount={agent.usedByCount}
          form={form}
          setForm={setForm}
          agents={agents}
          mcpServers={mcpServers}
          skills={skills}
          isSaving={saving}
          disabled={isBuiltIn || !canUpdate}
          onSave={{
            settings: handleSaveDetails,
            prompt: handleSavePrompts,
            tools: handleSaveTools,
            knowledgebases: handleSaveKbs,
            skills: handleSaveSkills,
            subagents: handleSaveSubagents,
            guardrails: handleSaveGuardrails,
          }}
        />

        {isOwner && (
          <SidebarTabsContent value="sharing">
            <SharingPanel kind="agent" id={agent.id} />
          </SidebarTabsContent>
        )}

        {isOwner && (
          <SidebarTabsContent value="danger">
            <DangerZoneCard
              description="Permanently delete this agent."
              consequences="Existing chats will remain as standalone conversations and linked subagent references will be removed."
              confirmTitle="Delete Agent"
              confirmDescription={`Are you sure you want to delete "${agent.name}"? This action cannot be undone.`}
              onDelete={handleDelete}
              isDeleting={deleting}
            />
          </SidebarTabsContent>
        )}
      </SidebarTabs>
    </PageContainer>
  );
}
