import type * as React from "react";
import type { Agent } from "@/types/agent/agent";
import type { AgentFormState } from "@/types/components/agent/use-agent-editor";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";

/** Per-tab save callbacks for the agent configuration editor. */
export interface AgentConfigSaveHandlers {
  settings: () => Promise<void> | void;
  prompt: () => Promise<void> | void;
  tools: () => Promise<void> | void;
  knowledgebases: () => Promise<void> | void;
  skills: () => Promise<void> | void;
  subagents: () => Promise<void> | void;
  guardrails: () => Promise<void> | void;
}

/** Props for the agent configuration tab panels container. */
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
