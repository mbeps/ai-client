"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { updateAgent } from "@/actions/agents/update-agent";
import {
  type AgentGuardrails,
  DEFAULT_AGENT_GUARDRAILS,
} from "@/config/agent-guardrails";
import { DEFAULT_ENABLED_TOOLS } from "@/config/tools";
import { useAppStore } from "@/lib/store/use-app-store";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { SkillMode } from "@/schemas/skill/skill-config";
import type { Agent } from "@/types/agent/agent";

export type AgentFormState = {
  name: string;
  description: string;
  modelId: string | null;
  reasoningEffort: ReasoningEffort | null;
  prompt: string;
  subagentPrompt: string;
  selectedKbIds: string[];
  selectedTools: Set<string>;
  skillMode: SkillMode;
  selectedSkillIds: Set<string>;
  promptMode: "all" | "none" | "specific";
  selectedPromptIds: Set<string>;
  selectedSubagentIds: string[];
  guardrails: AgentGuardrails;
};

/**
 * Builds initial form state from an Agent entity (or empty defaults).
 */
export function buildInitialAgentForm(agent?: Agent): AgentFormState {
  if (!agent) {
    return {
      name: "",
      description: "",
      modelId: null,
      reasoningEffort: null,
      prompt: "",
      subagentPrompt: "",
      selectedKbIds: [],
      selectedTools: new Set<string>(DEFAULT_ENABLED_TOOLS),
      skillMode: "dynamic",
      selectedSkillIds: new Set<string>(),
      promptMode: "all",
      selectedPromptIds: new Set<string>(),
      selectedSubagentIds: [],
      guardrails: DEFAULT_AGENT_GUARDRAILS,
    };
  }

  return {
    name: agent.name,
    description: agent.description ?? "",
    modelId: agent.modelId ?? null,
    reasoningEffort: agent.reasoningEffort ?? null,
    prompt: agent.prompt ?? "",
    subagentPrompt: agent.subagentPrompt ?? "",
    selectedKbIds: agent.knowledgebaseIds ?? [],
    selectedTools: new Set(agent.tools ?? []),
    skillMode: agent.skillMode || "dynamic",
    selectedSkillIds: new Set(agent.skillIds ?? []),
    promptMode: agent.promptMode || "all",
    selectedPromptIds: new Set(agent.promptIds ?? []),
    selectedSubagentIds: agent.subagentIds ?? [],
    guardrails: agent.guardrails ?? DEFAULT_AGENT_GUARDRAILS,
  };
}

/**
 * Manages form state and section-level save handlers for an existing Agent.
 */
export function useAgentEditor(agentId: string, agent?: Agent) {
  const loadAgents = useAppStore((state) => state.loadAgents);
  const [formState, setFormState] = useState<AgentFormState>(() =>
    buildInitialAgentForm(agent),
  );
  const [saving, setSaving] = useState(false);
  const isDirtyRef = useRef(false);
  const editVersionRef = useRef(0);
  const lastSyncedAgentIdRef = useRef<string | undefined>(agent?.id);

  useEffect(() => {
    if (!agent) return;
    if (lastSyncedAgentIdRef.current !== agent.id) {
      lastSyncedAgentIdRef.current = agent.id;
      isDirtyRef.current = false;
      setFormState(buildInitialAgentForm(agent));
      return;
    }
    if (!isDirtyRef.current) {
      setFormState(buildInitialAgentForm(agent));
    }
  }, [agent]);

  const setForm: React.Dispatch<React.SetStateAction<AgentFormState>> =
    useCallback((updater) => {
      isDirtyRef.current = true;
      editVersionRef.current += 1;
      setFormState(updater);
    }, []);

  const savePatch = async (
    patch: Parameters<typeof updateAgent>[1],
    successMessage: string,
  ) => {
    const saveVersion = editVersionRef.current;
    setSaving(true);
    try {
      const res = await updateAgent(agentId, patch);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to update agent");
        return;
      }
      if (editVersionRef.current === saveVersion) {
        isDirtyRef.current = false;
      }
      await loadAgents();
      toast.success(successMessage);
    } catch {
      toast.error("Failed to update agent");
    } finally {
      setSaving(false);
    }
  };

  return {
    form: formState,
    setForm,
    saving,
    handleSaveDetails: () => {
      if (!formState.name.trim()) return;
      return savePatch(
        {
          name: formState.name.trim(),
          description: formState.description.trim(),
          modelId: formState.modelId,
          reasoningEffort: formState.modelId ? formState.reasoningEffort : null,
        },
        "Agent details saved",
      );
    },
    handleSavePrompts: () =>
      savePatch(
        {
          prompt: formState.prompt,
          subagentPrompt: formState.subagentPrompt,
          promptMode: formState.promptMode,
          promptIds: Array.from(formState.selectedPromptIds),
        },
        "Prompts saved",
      ),
    handleSaveTools: () =>
      savePatch({ tools: Array.from(formState.selectedTools) }, "Tools saved"),
    handleSaveKbs: () =>
      savePatch(
        { knowledgebaseIds: formState.selectedKbIds },
        "Knowledge bases saved",
      ),
    handleSaveSkills: () =>
      savePatch(
        {
          skillMode: formState.skillMode,
          skillIds: Array.from(formState.selectedSkillIds),
        },
        "Skills saved",
      ),
    handleSaveSubagents: () =>
      savePatch(
        { subagentIds: formState.selectedSubagentIds },
        "Subagents saved",
      ),
    handleSaveGuardrails: () =>
      savePatch({ guardrails: formState.guardrails }, "Guardrails saved"),
  };
}
