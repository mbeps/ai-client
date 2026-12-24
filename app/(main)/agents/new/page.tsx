"use client";

import { Bot, ChevronLeft, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";
import { createAgent } from "@/actions/agents/create-agent";
import {
  AGENT_CONFIG_TABS,
  AgentConfigTabPanels,
} from "@/components/agent/agent-config-tabs";
import { buildInitialAgentForm } from "@/components/agent/use-agent-editor";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/shared/page-container";
import { SidebarTabs, SidebarTabsList } from "@/components/shared/sidebar-tabs";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Button } from "@/components/ui/button";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { useAppStore } from "@/lib/store/use-app-store";
import type { AgentFormState } from "@/types/components/agent/use-agent-editor";

/**
 * Dedicated page for creating a new custom Agent (/agents/new).
 */
export default function NewAgentPage() {
  const router = useRouter();
  const agents = useAppStore((state) => state.agents);
  const mcpServers = useAppStore((state) => state.mcpServers);
  const skills = useAppStore((state) => state.skills);
  const loadAgents = useAppStore((state) => state.loadAgents);

  const { isLoading: hydrationLoading } = useResourceHydration([
    "agents",
    "mcpServers",
    "skills",
    "prompts",
  ]);

  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("settings").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const [form, setForm] = useState<AgentFormState>(() =>
    buildInitialAgentForm(),
  );
  const [isCreating, setIsCreating] = useState(false);

  const handleCreate = async () => {
    if (!form.name.trim()) {
      toast.error("Agent name is required");
      setTab("settings");
      return;
    }

    setIsCreating(true);
    try {
      const res = await createAgent({
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        prompt: form.prompt.trim() || undefined,
        subagentPrompt: form.subagentPrompt.trim() || undefined,
        modelId: form.modelId,
        reasoningEffort: form.modelId ? form.reasoningEffort : null,
        knowledgebaseIds: form.selectedKbIds,
        tools: Array.from(form.selectedTools),
        skillMode: form.skillMode,
        skillIds: Array.from(form.selectedSkillIds),
        promptMode: form.promptMode,
        promptIds: Array.from(form.selectedPromptIds),
        subagentIds: form.selectedSubagentIds,
        guardrails: form.guardrails,
      });

      if (!res.ok) {
        toast.error(res.error.message || "Failed to create agent");
        return;
      }

      await loadAgents();
      toast.success("Agent created");
      router.push(ROUTES.AGENTS.detail(res.value.id));
    } catch {
      toast.error("Failed to create agent");
    } finally {
      setIsCreating(false);
    }
  };

  if (hydrationLoading && agents.length === 0) {
    return <EntityDetailSkeleton />;
  }

  return (
    <PageContainer className="space-y-6">
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground -ml-2 h-8 px-2"
          asChild
        >
          <Link href={ROUTES.AGENTS.path}>
            <ChevronLeft className="mr-1 h-4 w-4" />
            Back to Agents
          </Link>
        </Button>

        <PageHeader
          icon={<Bot className="text-primary h-7 w-7" />}
          title="New Agent"
          description="Configure a unified AI persona for direct chat or subagent delegation."
          action={
            <div className="flex items-center gap-2">
              <Button variant="outline" asChild disabled={isCreating}>
                <Link href={ROUTES.AGENTS.path}>
                  <X className="mr-2 h-4 w-4" />
                  Cancel
                </Link>
              </Button>
              <Button
                onClick={handleCreate}
                disabled={isCreating || !form.name.trim()}
              >
                <LoadingSwap isLoading={isCreating}>
                  <div className="flex items-center">
                    <Plus className="mr-2 h-4 w-4" />
                    Create Agent
                  </div>
                </LoadingSwap>
              </Button>
            </div>
          }
        />
      </div>

      <SidebarTabs value={tab} onValueChange={setTab} className="mt-6">
        <SidebarTabsList items={AGENT_CONFIG_TABS} />

        <AgentConfigTabPanels
          form={form}
          setForm={setForm}
          agents={agents}
          mcpServers={mcpServers}
          skills={skills}
          isSaving={isCreating}
          saveLabel="Create Agent"
          onSave={handleCreate}
        />
      </SidebarTabs>
    </PageContainer>
  );
}
