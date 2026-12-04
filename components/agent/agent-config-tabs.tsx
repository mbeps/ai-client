"use client";

import {
  BrainCircuit,
  Database,
  FileText,
  Network,
  Settings,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import type * as React from "react";
import { AgentGuardrailsTab } from "@/components/agent/agent-guardrails-tab";
import { AgentKnowledgebasesTab } from "@/components/agent/agent-knowledgebases-tab";
import { AgentPromptTab } from "@/components/agent/agent-prompt-tab";
import { AgentSettingsTab } from "@/components/agent/agent-settings-tab";
import type { AgentFormState } from "@/components/agent/use-agent-editor";
import {
  SidebarTabsContent,
  SidebarTabsTrigger,
} from "@/components/shared/sidebar-tabs";
import { SkillsConfigTab } from "@/components/shared/skills-config-tab";
import { SubagentsConfigTab } from "@/components/shared/subagents-config-tab";
import { ToolsConfigTab } from "@/components/shared/tools-config-tab";
import { toggleSetItem } from "@/lib/toggle-set-item";
import { updateBulkToolSelection } from "@/lib/update-bulk-tool-selection";
import type { Agent } from "@/types/agent/agent";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";

/**
 * Shared sidebar tab triggers for Agent configuration sections.
 */
export function AgentConfigTabTriggers() {
  return (
    <>
      <SidebarTabsTrigger value="settings">
        <Settings className="h-4 w-4" />
        Details & Model
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="prompt">
        <FileText className="h-4 w-4" />
        Prompts
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="tools">
        <Wrench className="h-4 w-4" />
        Tools & MCP
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="knowledgebases">
        <Database className="h-4 w-4" />
        Knowledge Bases
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="skills">
        <BrainCircuit className="h-4 w-4" />
        Skills
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="subagents">
        <Network className="h-4 w-4" />
        Subagents
      </SidebarTabsTrigger>
      <SidebarTabsTrigger value="guardrails">
        <ShieldCheck className="h-4 w-4" />
        Guardrails
      </SidebarTabsTrigger>
    </>
  );
}

export interface AgentConfigSaveHandlers {
  settings: () => Promise<void> | void;
  prompt: () => Promise<void> | void;
  tools: () => Promise<void> | void;
  knowledgebases: () => Promise<void> | void;
  skills: () => Promise<void> | void;
  subagents: () => Promise<void> | void;
  guardrails: () => Promise<void> | void;
}

export interface AgentConfigTabPanelsProps {
  agentId?: string;
  usedByCount?: number;
  form: AgentFormState;
  setForm: React.Dispatch<React.SetStateAction<AgentFormState>>;
  agents: Agent[];
  mcpServers: McpServer[];
  skills: Skill[];
  isSaving: boolean;
  disabled?: boolean;
  saveLabel?: string;
  onSave: AgentConfigSaveHandlers | (() => Promise<void> | void);
}

/**
 * Shared configuration tab panels for Agent creation and editing pages.
 */
export function AgentConfigTabPanels({
  agentId,
  usedByCount,
  form,
  setForm,
  agents,
  mcpServers,
  skills,
  isSaving,
  disabled = false,
  saveLabel,
  onSave,
}: AgentConfigTabPanelsProps) {
  const resolveSave = (key: keyof AgentConfigSaveHandlers) =>
    typeof onSave === "function" ? onSave : onSave[key];

  return (
    <>
      <SidebarTabsContent value="settings">
        <AgentSettingsTab
          name={form.name}
          onNameChange={(name) => setForm((p) => ({ ...p, name }))}
          description={form.description}
          onDescriptionChange={(description) =>
            setForm((p) => ({ ...p, description }))
          }
          modelId={form.modelId}
          onModelIdChange={(modelId) => setForm((p) => ({ ...p, modelId }))}
          reasoningEffort={form.reasoningEffort}
          onReasoningEffortChange={(reasoningEffort) =>
            setForm((p) => ({ ...p, reasoningEffort }))
          }
          onSave={resolveSave("settings")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="prompt">
        <AgentPromptTab
          agentId={agentId}
          prompt={form.prompt}
          onPromptChange={(prompt) => setForm((p) => ({ ...p, prompt }))}
          subagentPrompt={form.subagentPrompt}
          onSubagentPromptChange={(subagentPrompt) =>
            setForm((p) => ({ ...p, subagentPrompt }))
          }
          promptMode={form.promptMode}
          onPromptModeChange={(promptMode) =>
            setForm((p) => ({ ...p, promptMode }))
          }
          selectedPromptIds={form.selectedPromptIds}
          onTogglePromptId={(id) =>
            setForm((p) => ({
              ...p,
              selectedPromptIds: toggleSetItem(p.selectedPromptIds, id),
            }))
          }
          onSelectPromptIds={(ids) =>
            setForm((p) => ({ ...p, selectedPromptIds: ids }))
          }
          onSave={resolveSave("prompt")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="tools">
        <ToolsConfigTab
          mcpServers={mcpServers}
          selectedTools={form.selectedTools}
          onToggleTool={(serverId, toolName) =>
            setForm((p) => ({
              ...p,
              selectedTools: toggleSetItem(
                p.selectedTools,
                `${serverId}:tool:${toolName}`,
              ),
            }))
          }
          onBulkSelect={(serverId, toolNames, enabled) =>
            setForm((p) => ({
              ...p,
              selectedTools: updateBulkToolSelection(
                p.selectedTools,
                serverId,
                toolNames,
                enabled,
              ),
            }))
          }
          onSave={resolveSave("tools")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          description="Select tools and resources enabled for direct chats and isolated subagent runs with this agent."
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="knowledgebases">
        <AgentKnowledgebasesTab
          selectedKbIds={form.selectedKbIds}
          onToggleKb={(kbId) =>
            setForm((p) => ({
              ...p,
              selectedKbIds: p.selectedKbIds.includes(kbId)
                ? p.selectedKbIds.filter((id) => id !== kbId)
                : [...p.selectedKbIds, kbId],
            }))
          }
          onSave={resolveSave("knowledgebases")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="skills">
        <SkillsConfigTab
          agentId={agentId}
          skills={skills}
          skillMode={form.skillMode}
          onSkillModeChange={(skillMode) =>
            setForm((p) => ({ ...p, skillMode }))
          }
          selectedSkillIds={form.selectedSkillIds}
          onToggleSkill={(id) =>
            setForm((p) => ({
              ...p,
              selectedSkillIds: toggleSetItem(p.selectedSkillIds, id),
            }))
          }
          onSelectSkills={(ids) =>
            setForm((p) => ({ ...p, selectedSkillIds: ids }))
          }
          onSave={resolveSave("skills")}
          isSaving={isSaving}
          saveLabel={saveLabel ?? "Save Skills"}
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="subagents">
        <SubagentsConfigTab
          title="Linked Subagents"
          description="Link Leaf Agents or Built-in Agents that this agent can delegate tasks to via delegate_task. Linking subagents makes this an Orchestrator Agent."
          agentId={agentId}
          agents={agents}
          selectedSubagentIds={form.selectedSubagentIds}
          onToggleSubagent={(id) =>
            setForm((p) => ({
              ...p,
              selectedSubagentIds: p.selectedSubagentIds.includes(id)
                ? p.selectedSubagentIds.filter((s) => s !== id)
                : [...p.selectedSubagentIds, id],
            }))
          }
          usedByCount={usedByCount}
          onSave={resolveSave("subagents")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          disabled={disabled}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="guardrails">
        <AgentGuardrailsTab
          guardrails={form.guardrails}
          onGuardrailsChange={(guardrails) =>
            setForm((p) => ({ ...p, guardrails }))
          }
          onSave={resolveSave("guardrails")}
          isSaving={isSaving}
          saveLabel={saveLabel}
          disabled={disabled}
        />
      </SidebarTabsContent>
    </>
  );
}
