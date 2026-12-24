import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AGENT_CONFIG_TABS,
  AgentConfigTabPanels,
} from "@/components/agent/agent-config-tabs";
import { AgentPromptTab } from "@/components/agent/agent-prompt-tab";
import { AgentSettingsTab } from "@/components/agent/agent-settings-tab";
import type { AgentFormState } from "@/types/components/agent/use-agent-editor";
import type { AgentConfigTabPanelsProps } from "@/types/components/agent/agent-config-tabs";
import type { ToolPickerListProps } from "@/components/chat/tool-picker-list";
import type { PromptShortcutsSectionProps } from "@/components/shared/prompt-shortcuts-section";
import { SidebarTabs, SidebarTabsList } from "@/components/shared/sidebar-tabs";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";

vi.mock("@/hooks/use-knowledgebases", () => ({
  useKnowledgebases: () => ({ knowledgebases: [], isLoading: false }),
}));
vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: ({
    onSelect,
  }: {
    onSelect: (ids: Set<string>) => void;
  }) => (
    <button onClick={() => onSelect(new Set(["kb"]))}>
      Select knowledge base
    </button>
  ),
}));
vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (text: string) => void;
  }) => <textarea value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: ({
    id,
    value,
    onValueChange,
  }: {
    id: string;
    value: string;
    onValueChange: (id: string) => void;
  }) => (
    <select
      id={id}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="">Inherit model</option>
      <option value="model-1">Model One</option>
    </select>
  ),
}));
vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ModelReasoningEffortCard: ({
    onChange,
  }: {
    onChange: (effort: "high") => void;
  }) => <button onClick={() => onChange("high")}>Set high reasoning</button>,
}));
vi.mock("@/components/shared/prompt-shortcuts-section", () => ({
  PromptShortcutsSection: ({
    onPromptModeChange,
    onTogglePromptId,
    onSelectPromptIds,
  }: PromptShortcutsSectionProps) => (
    <>
      <button onClick={() => onPromptModeChange?.("specific")}>
        Select prompt mode
      </button>
      <button onClick={() => onTogglePromptId?.("prompt-1")}>
        Toggle prompt
      </button>
      <button onClick={() => onSelectPromptIds?.(new Set(["prompt-2"]))}>
        Replace prompts
      </button>
    </>
  ),
}));
vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: ({ onToggleTool, onBulkSelect }: ToolPickerListProps) => (
    <>
      <button onClick={() => onToggleTool("server", "read")}>
        Toggle tool
      </button>
      <button onClick={() => onBulkSelect("server", ["list", "read"], true)}>
        Select all tools
      </button>
    </>
  ),
}));
vi.mock("@/components/chat/skills-picker", () => ({
  SkillsPicker: ({
    onToggleSkill,
    onSelectSkills,
  }: {
    onToggleSkill: (id: string) => void;
    onSelectSkills: (ids: Set<string>) => void;
  }) => (
    <>
      <button onClick={() => onToggleSkill("skill-1")}>Toggle skill</button>
      <button onClick={() => onSelectSkills(new Set(["skill-2"]))}>
        Replace skills
      </button>
    </>
  ),
}));
vi.mock("@/components/shared/subagent-picker", () => ({
  SubagentPicker: ({ onToggle }: { onToggle: (id: string) => void }) => (
    <button onClick={() => onToggle("leaf")}>Toggle subagent</button>
  ),
}));

const initialForm: AgentFormState = {
  name: "Analyst",
  description: "Original description",
  modelId: null,
  reasoningEffort: null,
  prompt: "Original persona",
  subagentPrompt: "Original worker instructions",
  selectedKbIds: [],
  selectedTools: new Set(),
  skillMode: "dynamic",
  selectedSkillIds: new Set(),
  promptMode: "all",
  selectedPromptIds: new Set(),
  selectedSubagentIds: [],
  guardrails: DEFAULT_AGENT_GUARDRAILS,
};

function Editor({ onSave }: { onSave: AgentConfigTabPanelsProps["onSave"] }) {
  const [form, setForm] = useState(initialForm);
  const [tab, setTab] = useState("settings");
  return (
    <SidebarTabs value={tab} onValueChange={setTab}>
      <SidebarTabsList items={AGENT_CONFIG_TABS} />
      <AgentConfigTabPanels
        form={form}
        setForm={setForm}
        onSave={onSave}
        isSaving={false}
        agents={[]}
        mcpServers={[]}
        skills={[]}
      />
      <output data-testid="configuration">
        {JSON.stringify({
          ...form,
          selectedTools: Array.from(form.selectedTools),
          selectedSkillIds: Array.from(form.selectedSkillIds),
          selectedPromptIds: Array.from(form.selectedPromptIds),
        })}
      </output>
    </SidebarTabs>
  );
}

const readConfiguration = () =>
  JSON.parse(screen.getByTestId("configuration").textContent!);

describe("Agent configuration editor", () => {
  it("keeps an independent draft for settings, prompts, and knowledge bases", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    render(<Editor onSave={save} />);
    fireEvent.change(screen.getByLabelText("Agent Name"), {
      target: { value: "Reviewer" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "Reviews drafts" },
    });
    await user.selectOptions(
      screen.getByLabelText("Default Model (Optional)"),
      "model-1",
    );
    await user.click(
      screen.getByRole("button", { name: "Set high reasoning" }),
    );
    expect(readConfiguration()).toMatchObject({
      name: "Reviewer",
      description: "Reviews drafts",
      modelId: "model-1",
      reasoningEffort: "high",
    });
    await user.selectOptions(
      screen.getByLabelText("Default Model (Optional)"),
      "",
    );
    expect(readConfiguration().modelId).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save Details" }));

    await user.click(screen.getByRole("tab", { name: "Prompts" }));
    const [persona, worker] = screen.getAllByRole("textbox");
    fireEvent.change(persona, { target: { value: "Edit drafts" } });
    fireEvent.change(worker, { target: { value: "Check references" } });
    await user.click(
      screen.getByRole("button", { name: "Select prompt mode" }),
    );
    await user.click(screen.getByRole("button", { name: "Toggle prompt" }));
    expect(readConfiguration().selectedPromptIds).toEqual(["prompt-1"]);
    await user.click(screen.getByRole("button", { name: "Replace prompts" }));
    expect(readConfiguration()).toMatchObject({
      prompt: "Edit drafts",
      subagentPrompt: "Check references",
      promptMode: "specific",
      selectedPromptIds: ["prompt-2"],
    });

    await user.click(screen.getByRole("tab", { name: "Knowledge Bases" }));
    await user.click(
      screen.getByRole("button", { name: "Select knowledge base" }),
    );
    expect(readConfiguration().selectedKbIds).toEqual(["kb"]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("wires tool, skill, subagent and guardrail changes to their distinct save handlers", async () => {
    const user = userEvent.setup();
    const saves = {
      settings: vi.fn(),
      prompt: vi.fn(),
      tools: vi.fn(),
      knowledgebases: vi.fn(),
      skills: vi.fn(),
      subagents: vi.fn(),
      guardrails: vi.fn(),
    };
    render(<Editor onSave={saves} />);
    await user.click(screen.getByRole("tab", { name: "Tools & MCP" }));
    await user.click(screen.getByRole("button", { name: "Toggle tool" }));
    expect(readConfiguration().selectedTools).toEqual(["server:tool:read"]);
    await user.click(screen.getByRole("button", { name: "Select all tools" }));
    expect(readConfiguration().selectedTools).toEqual([
      "server:tool:read",
      "server:tool:list",
    ]);
    await user.click(screen.getByRole("button", { name: "Save Tools" }));

    await user.click(screen.getByRole("tab", { name: "Skills" }));
    await user.click(screen.getByText("Specific Skills"));
    await user.click(screen.getByRole("button", { name: "Toggle skill" }));
    expect(readConfiguration().selectedSkillIds).toEqual(["skill-1"]);
    await user.click(screen.getByRole("button", { name: "Replace skills" }));
    expect(readConfiguration()).toMatchObject({
      skillMode: "specific",
      selectedSkillIds: ["skill-2"],
    });
    await user.click(screen.getByRole("button", { name: "Save Skills" }));

    await user.click(screen.getByRole("tab", { name: "Subagents" }));
    const toggle = screen.getByRole("button", { name: "Toggle subagent" });
    await user.click(toggle);
    expect(readConfiguration().selectedSubagentIds).toEqual(["leaf"]);
    await user.click(toggle);
    expect(readConfiguration().selectedSubagentIds).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Save Subagents" }));

    await user.click(screen.getByRole("tab", { name: "Guardrails" }));
    await user.click(
      screen.getByRole("combobox", { name: "Scratchpad Access" }),
    );
    await user.click(await screen.findByRole("option", { name: "Read Only" }));
    expect(readConfiguration().guardrails.scratchpadAccess).toBe("read_only");
    await user.click(screen.getByRole("button", { name: "Save Guardrails" }));
    for (const save of [
      saves.tools,
      saves.skills,
      saves.subagents,
      saves.guardrails,
    ]) {
      expect(save).toHaveBeenCalledOnce();
    }
    expect(saves.settings).not.toHaveBeenCalled();
  });

  it("prevents prompt saving while busy or read-only", () => {
    const defaults = {
      prompt: "Persona",
      subagentPrompt: "Worker",
      onPromptChange: vi.fn(),
      onSubagentPromptChange: vi.fn(),
      onSave: vi.fn(),
    };
    const { rerender } = render(<AgentPromptTab {...defaults} isSaving />);
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
    rerender(<AgentPromptTab {...defaults} disabled />);
    expect(
      screen.queryByRole("button", { name: "Save Changes" }),
    ).not.toBeInTheDocument();
  });

  it("clears the default model and effort without allowing a duplicate save", async () => {
    const user = userEvent.setup();
    const onModelIdChange = vi.fn();
    const onReasoningEffortChange = vi.fn();
    render(
      <AgentSettingsTab
        name="Reviewer"
        description=""
        modelId="model-1"
        reasoningEffort="high"
        onNameChange={vi.fn()}
        onDescriptionChange={vi.fn()}
        onModelIdChange={onModelIdChange}
        onReasoningEffortChange={onReasoningEffortChange}
        onSave={vi.fn()}
        isSaving
      />,
    );
    expect(screen.getByRole("button", { name: "Save Details" })).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: "Clear default model" }),
    );
    expect(onModelIdChange).toHaveBeenCalledExactlyOnceWith(null);
    expect(onReasoningEffortChange).toHaveBeenCalledExactlyOnceWith(null);
  });
});
