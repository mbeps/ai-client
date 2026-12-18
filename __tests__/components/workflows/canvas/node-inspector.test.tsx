import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ToolPickerListProps } from "@/components/chat/tool-picker-list";
import {
  WorkflowNodeInspectorView,
  type WorkflowNodeInspectorViewProps,
} from "@/components/workflows/canvas/workflow-node-inspector-view";
import type { Agent } from "@/types/agent/agent";
import type { McpServer } from "@/types/mcp/mcp-server";
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeData,
} from "@/types/workflows/workflow";

vi.mock("@/components/shared/markdown-tab-editor", () => ({
  MarkdownTabEditor: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (text: string) => void;
    placeholder: string;
  }) => (
    <textarea
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: ({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (id: string) => void;
  }) => (
    <select
      aria-label="Model override"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="">Default model</option>
      <option value="model">Other model</option>
    </select>
  ),
}));
vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ModelReasoningEffortCard: ({
    onChange,
  }: {
    onChange: (effort: "high") => void;
  }) => <button onClick={() => onChange("high")}>High effort</button>,
}));
vi.mock("@/components/chat/knowledgebase-picker", () => ({
  KnowledgebasePicker: ({
    onSelect,
  }: {
    onSelect: (ids: Set<string>) => void;
  }) => <button onClick={() => onSelect(new Set(["kb-1"]))}>Select KB</button>,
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
        Select skills
      </button>
    </>
  ),
}));
vi.mock("@/components/shared/subagent-picker", () => ({
  SubagentPicker: ({
    onToggle,
    onSelectIds,
  }: {
    onToggle: (id: string) => void;
    onSelectIds: (ids: string[]) => void;
  }) => (
    <>
      <button onClick={() => onToggle("agent-1")}>Toggle subagent</button>
      <button onClick={() => onSelectIds(["agent-2"])}>Select subagents</button>
    </>
  ),
}));
vi.mock("@/components/chat/tool-picker-list", () => ({
  ToolPickerList: ({
    onToggleTool,
    onBulkSelect,
    onBulkSelectBatch,
    servers,
  }: ToolPickerListProps) => (
    <>
      <span>{servers.map(({ id }) => id).join(", ")}</span>
      <button onClick={() => onToggleTool("crm", "lookup")}>Toggle CRM</button>
      <button onClick={() => onToggleTool("internal", "remember")}>
        Toggle internal
      </button>
      <button onClick={() => onBulkSelect("calendar", ["read"], true)}>
        Add calendar
      </button>
      <button
        onClick={() =>
          onBulkSelectBatch?.(
            [
              { serverId: "crm", toolNames: ["lookup"] },
              { serverId: "calendar", toolNames: ["read"] },
            ],
            false,
          )
        }
      >
        Clear apps
      </button>
    </>
  ),
}));

const ai = {
  kind: "ai_step",
  variableName: "step",
  prompt: "",
  requiresReview: false,
  mcpServerIds: [],
  toolIds: [],
} satisfies WorkflowNodeData;
const branch = {
  kind: "if_condition",
  variableName: "branch",
  evaluationMode: "deterministic",
  logic: "and",
  rules: [],
} satisfies WorkflowNodeData;
const filter = {
  kind: "filter",
  variableName: "filter",
  evaluationMode: "deterministic",
  logic: "and",
  rules: [],
  itemsTemplate: "",
} satisfies WorkflowNodeData;
const loop = {
  kind: "loop",
  variableName: "loop",
  mode: "for_each",
  maxIterations: 20,
} satisfies WorkflowNodeData;
const input = {
  kind: "manual_trigger",
  variableName: "input",
} satisfies WorkflowNodeData;

function node(id: string, data: WorkflowNodeData): WorkflowNode {
  return { id, type: data.kind, name: id, position: { x: 0, y: 0 }, data };
}

function edge(
  sourceNodeId: string,
  targetNodeId: string,
  sourceHandle = "main",
): WorkflowEdge {
  return {
    id: `${sourceNodeId}-${targetNodeId}`,
    sourceNodeId,
    targetNodeId,
    sourceHandle,
    targetHandle: "main",
  };
}

function Inspector({
  data,
  upstream = [node("trigger", input)],
  edges = [edge("trigger", "selected")],
  ...props
}: {
  data: WorkflowNodeData;
  upstream?: WorkflowNode[];
  edges?: WorkflowEdge[];
  onBack?: () => void;
  onDeleteNode?: (id: string) => void;
  mcpServers?: McpServer[];
  agents?: Agent[];
}) {
  const [selected, setSelected] = useState(() => node("selected", data));
  return (
    <>
      <WorkflowNodeInspectorView
        node={selected}
        allNodes={[...upstream, selected]}
        edges={edges}
        workflowId="workflow"
        mcpServers={[]}
        onBack={vi.fn()}
        onDeleteNode={vi.fn()}
        onUpdateNode={(_id, patch) =>
          setSelected((current) => ({ ...current, ...patch }))
        }
        {...props}
      />
      <output data-testid="node-data">{JSON.stringify(selected.data)}</output>
    </>
  );
}

const readData = () => JSON.parse(screen.getByTestId("node-data").textContent!);

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  trigger: HTMLElement,
  name: string,
) {
  await user.click(trigger);
  await user.click(await screen.findByRole("option", { name }));
}

describe("Workflow node inspector", () => {
  it("collects reachable outputs once, including loop handles and nonempty structured fields", async () => {
    const upstream = [
      node("row", { ...loop, variableName: "row" }),
      node("batch", { ...loop, variableName: "batch" }),
      node("pruned", filter),
      node("result", {
        ...ai,
        outputMode: "structured",
        structuredOutputSchema: {
          fields: [
            { id: "a", name: " summary ", type: "string", required: true },
            { id: "b", name: " ", type: "string", required: false },
          ],
        },
      }),
      node("blank", { ...input, variableName: "" }),
      node("unrelated", { ...input, variableName: "unrelated" }),
    ];
    const user = userEvent.setup();
    const onDeleteNode = vi.fn();
    const onBack = vi.fn();
    render(
      <Inspector
        data={ai}
        upstream={upstream}
        onDeleteNode={onDeleteNode}
        onBack={onBack}
        edges={[
          edge("row", "selected", "body"),
          edge("batch", "row", "done"),
          edge("pruned", "batch"),
          edge("result", "pruned"),
          edge("blank", "result"),
          edge("missing", "selected"),
          edge("selected", "result"),
          edge("result", "selected"),
        ]}
      />,
    );
    for (const variable of [
      "row.item",
      "row.index",
      "batch.results",
      "batch.items",
      "filter.items",
      "step.summary",
    ]) {
      expect(
        screen.getByRole("button", { name: `{{${variable}}}` }),
      ).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("button", { name: "{{unrelated}}" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "{{row.item}}" }));
    await user.click(screen.getByRole("button", { name: "{{step.summary}}" }));
    expect(readData().prompt).toBe("{{row.item}} {{step.summary}}");
    fireEvent.change(screen.getByLabelText("Node Name"), {
      target: { value: "Analyst" },
    });
    expect(screen.getByLabelText("Node Name")).toHaveValue("Analyst");
    fireEvent.change(screen.getByLabelText("Variable Name"), {
      target: { value: "analyst" },
    });
    expect(readData().variableName).toBe("analyst");
    await user.click(screen.getByRole("button", { name: "Back to palette" }));
    await user.click(screen.getByRole("button", { name: "Delete Node" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onDeleteNode).toHaveBeenCalledExactlyOnceWith("selected");
  });

  it.each([
    [{ ...branch, evaluationMode: "llm" }, "llmConditionPrompt", "{{input}}"],
    [
      { ...branch, evaluationMode: "llm", llmConditionPrompt: "Judge" },
      "llmConditionPrompt",
      "Judge {{input}}",
    ],
    [
      {
        kind: "http_request",
        variableName: "http",
        method: "POST",
        url: "",
        headers: [],
      },
      "body",
      "{{input}}",
    ],
    [
      {
        kind: "http_request",
        variableName: "http",
        method: "POST",
        url: "",
        headers: [],
        body: "Payload",
      },
      "body",
      "Payload {{input}}",
    ],
    [loop, "itemsTemplate", "{{input}}"],
    [filter, "itemsTemplate", "{{input}}"],
  ] satisfies [WorkflowNodeData, string, string][])(
    "inserts an upstream reference into a node's editable input (%j)",
    async (data, field, expected) => {
      const user = userEvent.setup();
      render(<Inspector data={data} />);
      await user.click(screen.getByRole("button", { name: "{{input}}" }));
      expect(readData()[field]).toBe(expected);
    },
  );

  it.each([
    input,
    { kind: "webhook_trigger", variableName: "webhook" },
    branch,
    { ...loop, mode: "count" },
  ] satisfies WorkflowNodeData[])(
    "does not change nodes that have no insertion target (%j)",
    async (data) => {
      const user = userEvent.setup();
      render(<Inspector data={data} />);
      await user.click(screen.getByRole("button", { name: "{{input}}" }));
      expect(readData()).toEqual(data);
    },
  );

  it("persists rule edits, logic and LLM settings across filter mode changes", async () => {
    const user = userEvent.setup();
    render(<Inspector data={filter} />);
    const template = screen.getByLabelText("Items Array Template");
    fireEvent.change(template, { target: { value: "{{source.items}}" } });
    expect(readData().itemsTemplate).toBe("{{source.items}}");
    await choose(
      user,
      screen.getByRole("combobox", { name: "Rule Logic" }),
      "Any rule matches (OR)",
    );
    expect(readData().logic).toBe("or");

    const addRule = screen.getByRole("button", { name: "Add Rule" });
    await user.click(addRule);
    await user.click(addRule);
    const [left] = screen.getAllByPlaceholderText("{{item.priority}}");
    fireEvent.change(left, { target: { value: "{{item.name}}" } });
    fireEvent.change(screen.getAllByPlaceholderText("Expected value")[0], {
      target: { value: "urgent" },
    });
    expect(
      readData().rules.map(({ leftTemplate, rightValue }) => [
        leftTemplate,
        rightValue,
      ]),
    ).toEqual([
      ["{{item.name}}", "urgent"],
      ["{{item}}", ""],
    ]);
    await choose(
      user,
      screen.getByRole("combobox", { name: "Rule Logic" }),
      "All rules match (AND)",
    );
    await choose(
      user,
      screen.getAllByRole("combobox").find((e) => e.textContent === "Equals")!,
      "Is Empty",
    );
    expect(screen.getAllByPlaceholderText("Expected value")).toHaveLength(1);
    await choose(
      user,
      screen
        .getAllByRole("combobox")
        .find((e) => e.textContent === "Is Empty")!,
      "Is Not Empty",
    );
    expect(screen.getAllByPlaceholderText("Expected value")).toHaveLength(1);
    await user.click(screen.getAllByRole("button", { name: "Remove rule" })[0]);
    expect(readData().rules).toHaveLength(1);

    await choose(
      user,
      screen.getByRole("combobox", { name: "Evaluation Mode" }),
      "LLM Filter",
    );
    const criteria = screen.getByLabelText("Filter Criteria Prompt");
    expect(criteria).toHaveValue("");
    fireEvent.change(criteria, { target: { value: "Keep urgent items" } });
    const model = screen.getByLabelText("Model override");
    await user.selectOptions(model, "model");
    await user.click(screen.getByRole("button", { name: "High effort" }));
    expect(readData()).toMatchObject({
      llmFilterPrompt: "Keep urgent items",
      modelId: "model",
      reasoningEffort: "high",
    });
    await user.selectOptions(model, "");
    await user.click(
      screen.getByRole("switch", { name: "Continue when empty" }),
    );
    expect(readData()).toMatchObject({
      continueWhenEmpty: false,
      rules: [expect.objectContaining({ leftTemplate: "{{item}}" })],
    });
    expect(readData()).not.toHaveProperty("reasoningEffort");
  });

  it("can select hybrid branch evaluation with rules and a model override", async () => {
    const user = userEvent.setup();
    render(<Inspector data={branch} />);
    await choose(
      user,
      screen.getAllByRole("combobox")[0],
      "Hybrid (Rules + LLM)",
    );
    await choose(
      user,
      screen.getAllByRole("combobox")[1],
      "ANY rule matches (OR)",
    );
    await user.click(screen.getByRole("button", { name: "Add Rule" }));
    fireEvent.change(screen.getByLabelText("LLM Condition Prompt"), {
      target: { value: "Check amount" },
    });
    const model = screen.getByLabelText("Model override");
    await user.selectOptions(model, "model");
    await user.click(screen.getByRole("button", { name: "High effort" }));
    expect(readData()).toMatchObject({
      evaluationMode: "hybrid",
      logic: "or",
      llmConditionPrompt: "Check amount",
      modelId: "model",
      reasoningEffort: "high",
      rules: [expect.objectContaining({ operator: "equals" })],
    });
    await user.selectOptions(model, "");
    expect(readData()).not.toHaveProperty("modelId");
    expect(readData()).not.toHaveProperty("reasoningEffort");
  });

  it("updates loop templates and clamps counts and maximum iterations", async () => {
    const user = userEvent.setup();
    render(<Inspector data={loop} />);
    fireEvent.change(screen.getByLabelText("Items Array Template"), {
      target: { value: "{{rows}}" },
    });
    expect(readData().itemsTemplate).toBe("{{rows}}");
    await choose(
      user,
      screen.getByRole("combobox", { name: "Loop Mode" }),
      "Fixed Count",
    );
    const count = screen.getByLabelText("Iteration Count");
    const max = screen.getByLabelText("Max Iterations");
    expect(count).toHaveValue(1);
    fireEvent.change(count, { target: { value: "100" } });
    expect(count).toHaveValue(50);
    fireEvent.change(count, { target: { value: "" } });
    expect(count).toHaveValue(1);
    fireEvent.change(max, { target: { value: "5" } });
    expect(max).toHaveValue(5);
    fireEvent.change(max, { target: { value: "" } });
    expect(max).toHaveValue(1);
  });

  it("persists AI step tool selections and adds only enabled connector IDs to the scoped list", async () => {
    const user = userEvent.setup();
    render(
      <Inspector
        data={{ ...ai, mcpServerIds: ["existing"] }}
        mcpServers={
          [
            { id: "crm", enabled: true },
            { id: "disabled", enabled: false },
          ] as McpServer[]
        }
      />,
    );
    fireEvent.change(screen.getByPlaceholderText(/instruct the AI/i), {
      target: { value: "Summarize" },
    });
    expect(readData().prompt).toBe("Summarize");
    await user.click(screen.getByRole("button", { name: /connected apps/i }));
    expect(screen.getByText("crm")).toBeInTheDocument();
    expect(screen.queryByText(/disabled/)).not.toBeInTheDocument();
    const crm = screen.getByRole("button", { name: "Toggle CRM" });
    await user.click(crm);
    expect(readData()).toMatchObject({
      toolIds: ["crm:tool:lookup"],
      mcpServerIds: ["existing", "crm"],
    });
    await user.click(crm);
    await user.click(crm);
    await user.click(screen.getByRole("button", { name: "Toggle internal" }));
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    await user.click(screen.getByRole("button", { name: "Add calendar" }));
    expect(readData().mcpServerIds).toEqual(["existing", "crm", "calendar"]);
    await user.click(screen.getByRole("button", { name: "Clear apps" }));
    expect(readData().toolIds).toEqual(["internal:tool:remember"]);
    await choose(
      user,
      screen.getByRole("combobox"),
      "Ask before running tools",
    );
    expect(readData().toolApprovalMode).toBe("ask");
  });

  it("can edit a rule whose original comparison value was omitted", () => {
    render(
      <Inspector
        data={{
          ...filter,
          rules: [
            { id: "existing", leftTemplate: "{{item}}", operator: "equals" },
          ],
        }}
      />,
    );
    const expected = screen.getByPlaceholderText("Expected value");
    expect(expected).toHaveValue("");
    fireEvent.change(expected, { target: { value: "ready" } });
    expect(readData().rules[0].rightValue).toBe("ready");
  });

  it("sets AI step knowledge, skills, subagents and model overrides", async () => {
    const user = userEvent.setup();
    render(<Inspector data={ai} />);
    await user.click(screen.getByRole("button", { name: "Knowledgebase" }));
    await user.click(screen.getByRole("button", { name: "Select KB" }));
    expect(readData().knowledgeBaseIds).toEqual(["kb-1"]);
    const skills = screen.getByRole("button", { name: "Skills" });
    await user.click(skills);
    await choose(user, screen.getByRole("combobox"), "Specific Skills");
    await user.click(screen.getByRole("button", { name: "Toggle skill" }));
    expect(readData().skillIds).toEqual(["skill-1"]);
    await user.click(screen.getByRole("button", { name: "Select skills" }));
    await user.click(screen.getByRole("button", { name: "Toggle subagent" }));
    expect(readData().subagentIds).toEqual(["agent-1"]);
    await user.click(screen.getByRole("button", { name: "Toggle subagent" }));
    expect(readData().subagentIds).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Select subagents" }));
    expect(readData()).toMatchObject({
      skillIds: ["skill-2"],
      subagentIds: ["agent-2"],
    });

    await user.click(screen.getByRole("button", { name: "More" }));
    const model = screen.getByLabelText("Model override");
    await user.selectOptions(model, "model");
    await user.click(screen.getByRole("button", { name: "High effort" }));
    expect(readData()).toMatchObject({
      modelId: "model",
      reasoningEffort: "high",
    });
    await user.selectOptions(model, "");
    expect(readData()).not.toHaveProperty("reasoningEffort");
  });
});

describe("AI step output schema", () => {
  it("edits nested fields and preserves the schema when switching output modes", async () => {
    const user = userEvent.setup();
    render(<Inspector data={{ ...ai, canvasMode: "markdown" }} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    const outputMode = screen
      .getAllByRole("combobox")
      .find((e) => e.textContent === "Canvas (Artifact)")!;
    await choose(user, outputMode, "Structured JSON");

    const add = screen.getByRole("button", { name: "Add field" });
    await user.click(add);
    await user.click(add);
    const [first, second] = screen.getAllByPlaceholderText("fieldName");
    fireEvent.change(first, { target: { value: "text" } });
    expect(screen.getByText(/reserved field name/)).toBeInTheDocument();
    fireEvent.change(first, { target: { value: "bad name" } });
    expect(screen.getByText(/must start with a letter/i)).toBeInTheDocument();
    fireEvent.change(first, { target: { value: "rows" } });
    fireEvent.change(second, { target: { value: "rows" } });
    expect(screen.getAllByText('Duplicate field name "rows".')).toHaveLength(2);
    fireEvent.change(second, { target: { value: "notes" } });
    fireEvent.change(
      screen.getAllByPlaceholderText("Description (optional)")[0],
      { target: { value: "Grouped rows" } },
    );
    await user.click(screen.getAllByRole("switch", { name: "Required" })[0]);
    await choose(
      user,
      screen.getAllByRole("combobox").find((e) => e.textContent === "Text")!,
      "List of Objects",
    );
    const addItem = screen.getByRole("button", { name: "Add item field" });
    await user.click(addItem);
    await user.click(addItem);
    const [subfield] = screen.getAllByPlaceholderText("itemField");
    fireEvent.change(subfield, { target: { value: "rank" } });
    const subfieldType =
      subfield.parentElement!.querySelector<HTMLElement>('[role="combobox"]')!;
    await choose(user, subfieldType, "Number");
    await user.click(
      screen.getAllByRole("switch", { name: "Required subfield" })[0],
    );
    await user.click(
      screen.getAllByRole("button", { name: "Remove subfield" })[1],
    );
    await user.click(
      screen.getAllByRole("button", { name: "Remove field", exact: true })[1],
    );
    expect(readData().structuredOutputSchema.fields).toEqual([
      expect.objectContaining({
        name: "rows",
        description: "Grouped rows",
        required: false,
        type: "object_array",
        itemFields: [
          expect.objectContaining({
            name: "rank",
            type: "number",
            required: false,
          }),
        ],
      }),
    ]);

    await choose(user, outputMode, "Plain text");
    expect(readData().canvasMode).toBe("disabled");
    await choose(user, outputMode, "Canvas (Artifact)");
    expect(readData().canvasMode).toBe("inherit");
    await choose(
      user,
      screen
        .getAllByRole("combobox")
        .find((e) => e.textContent === "Inherit workflow default")!,
      "Spreadsheet",
    );
    expect(readData().canvasMode).toBe("spreadsheet");
    await choose(user, outputMode, "Structured JSON");
    expect(screen.getByDisplayValue("rank")).toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: "Human Review Gate" }));
    await choose(
      user,
      screen
        .getAllByRole("combobox")
        .find((e) => e.textContent === "After step completes")!,
      "Before running step",
    );
    expect(readData()).toMatchObject({
      requiresReview: true,
      reviewTiming: "before",
    });
  });

  it("enforces the editor limits for both top-level and nested fields", async () => {
    const user = userEvent.setup();
    const fields = Array.from({ length: 30 }, (_, i) => ({
      id: `field-${i}`,
      name: `field${i}`,
      type: "string" as const,
      required: true,
    }));
    render(
      <Inspector
        data={{
          ...ai,
          outputMode: "structured",
          structuredOutputSchema: {
            fields: [
              {
                ...fields[0],
                type: "object_array",
                itemFields: Array.from({ length: 15 }, (_, i) => ({
                  id: `item-${i}`,
                  name: `item${i}`,
                  type: "number",
                  required: true,
                })),
              },
              ...fields.slice(1),
            ],
          },
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "Add field" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Add item field" }),
    ).toBeDisabled();
  });
});

it.each([undefined, false, true])(
  "offers the correct linked agent action (built-in: %s)",
  async (isBuiltIn) => {
    const user = userEvent.setup();
    const agents =
      isBuiltIn === undefined
        ? []
        : [{ id: "agent-1", name: "Reviewer", isBuiltIn } as Agent];
    render(<Inspector data={{ ...ai, agentId: "agent-1" }} agents={agents} />);
    if (isBuiltIn === undefined) {
      expect(screen.getByText("Linked agent not found")).toBeInTheDocument();
    } else {
      expect(screen.getByRole("link", { name: "Edit agent" })).toHaveAttribute(
        "href",
        isBuiltIn ? "/agents" : "/agents/agent-1",
      );
    }
    await user.click(screen.getByRole("button", { name: "Detach" }));
    expect(readData()).not.toHaveProperty("agentId");
  },
);
