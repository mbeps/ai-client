import { defineCatalog } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";

const chartSeriesSchema = z.array(
  z.object({
    key: z.string(),
    label: z.string(),
    color: z.string().optional(),
  }),
);

const generativeUIComponents = {
  Stack: {
    props: z.object({
      direction: z.enum(["vertical", "horizontal"]).optional(),
      gap: z.enum(["none", "sm", "md", "lg"]).optional(),
      align: z.enum(["start", "center", "end", "stretch"]).optional(),
      justify: z.enum(["start", "center", "end", "between"]).optional(),
      wrap: z.boolean().optional(),
    }),
    slots: ["default"],
    description:
      "Flex container arranging child elements vertically or horizontally.",
  },
  Grid: {
    props: z.object({
      columns: z.number().int().min(1).max(6).optional(),
      gap: z.enum(["sm", "md", "lg"]).optional(),
    }),
    slots: ["default"],
    description: "Responsive multi-column grid layout container.",
  },
  Card: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
    }),
    slots: ["default"],
    description:
      "Bordered surface container with optional header title and description.",
  },
  Separator: {
    props: z.object({
      orientation: z.enum(["horizontal", "vertical"]).optional(),
    }),
    description: "Visual divider between sections.",
  },
  Text: {
    props: z.object({
      content: z.string(),
      variant: z
        .enum(["body", "heading", "subheading", "muted", "code"])
        .optional(),
    }),
    description:
      "Typography block for headings, body text, muted captions, or code.",
  },
  Metric: {
    props: z.object({
      label: z.string(),
      value: z.union([z.string(), z.number()]),
      change: z.string().optional(),
      trend: z.enum(["up", "down", "neutral"]).optional(),
    }),
    description:
      "KPI metric display with label, primary value, and optional delta trend.",
  },
  Badge: {
    props: z.object({
      label: z.string(),
      variant: z
        .enum(["default", "secondary", "destructive", "outline"])
        .optional(),
    }),
    description: "Compact status pill or tag.",
  },
  Alert: {
    props: z.object({
      title: z.string().optional(),
      description: z.string(),
      variant: z.enum(["default", "destructive"]).optional(),
    }),
    description: "Callout banner for informational notices or warnings.",
  },
  Progress: {
    props: z.object({
      value: z.number().min(0).max(100),
      label: z.string().optional(),
      showValue: z.boolean().optional(),
    }),
    description: "Horizontal progress bar (0 to 100).",
  },
  DataTable: {
    props: z.object({
      columns: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          sortable: z.boolean().optional(),
        }),
      ),
      data: z.array(z.record(z.string(), z.unknown())),
      searchable: z.boolean().optional(),
      pageSize: z.number().int().positive().optional(),
    }),
    description: "Client-side sortable and searchable data table.",
  },
  Tabs: {
    props: z.object({
      tabs: z.array(
        z.object({
          value: z.string(),
          label: z.string(),
        }),
      ),
      defaultValue: z.string().optional(),
    }),
    slots: ["default"],
    description: "Tabbed container switching between child panels.",
  },
  Accordion: {
    props: z.object({
      items: z.array(
        z.object({
          value: z.string(),
          title: z.string(),
          content: z.string(),
        }),
      ),
      type: z.enum(["single", "multiple"]).optional(),
      defaultValue: z.union([z.string(), z.array(z.string())]).optional(),
    }),
    description: "Collapsible sections for progressive disclosure.",
  },
  Button: {
    props: z.object({
      label: z.string(),
      variant: z
        .enum(["default", "secondary", "destructive", "outline", "ghost"])
        .optional(),
      size: z.enum(["default", "sm", "lg"]).optional(),
      disabled: z.boolean().optional(),
    }),
    description: "Interactive button supporting click action bindings.",
  },
  Input: {
    props: z.object({
      label: z.string().optional(),
      placeholder: z.string().optional(),
      type: z
        .enum(["text", "number", "email", "password", "search"])
        .optional(),
      value: z.string().optional(),
    }),
    description: "Single-line text or numeric input supporting $bindState.",
  },
  Textarea: {
    props: z.object({
      label: z.string().optional(),
      placeholder: z.string().optional(),
      rows: z.number().int().positive().optional(),
      value: z.string().optional(),
    }),
    description: "Multi-line text input supporting $bindState.",
  },
  Select: {
    props: z.object({
      label: z.string().optional(),
      placeholder: z.string().optional(),
      options: z.array(
        z.object({
          label: z.string(),
          value: z.string(),
        }),
      ),
      value: z.string().optional(),
    }),
    description: "Dropdown select input supporting $bindState.",
  },
  Switch: {
    props: z.object({
      label: z.string(),
      checked: z.boolean().optional(),
      description: z.string().optional(),
    }),
    description: "Boolean toggle switch supporting $bindState.",
  },
  Checkbox: {
    props: z.object({
      label: z.string(),
      checked: z.boolean().optional(),
      description: z.string().optional(),
    }),
    description: "Boolean checkbox supporting $bindState.",
  },
  Slider: {
    props: z.object({
      label: z.string().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().positive().optional(),
      value: z.number().optional(),
    }),
    description: "Numeric range slider supporting $bindState.",
  },
  AreaChart: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      data: z.array(z.record(z.string(), z.unknown())),
      xKey: z.string(),
      series: chartSeriesSchema,
      stacked: z.boolean().optional(),
    }),
    description: "Shadcn/Recharts area chart for time-series or trend data.",
  },
  BarChart: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      data: z.array(z.record(z.string(), z.unknown())),
      xKey: z.string(),
      series: chartSeriesSchema,
      stacked: z.boolean().optional(),
      horizontal: z.boolean().optional(),
    }),
    description: "Shadcn/Recharts bar chart for categorical comparisons.",
  },
  LineChart: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      data: z.array(z.record(z.string(), z.unknown())),
      xKey: z.string(),
      series: chartSeriesSchema,
    }),
    description: "Shadcn/Recharts line chart for continuous series.",
  },
  PieChart: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      data: z.array(z.record(z.string(), z.unknown())),
      nameKey: z.string(),
      valueKey: z.string(),
      donut: z.boolean().optional(),
    }),
    description:
      "Shadcn/Recharts pie or donut chart for part-to-whole proportions.",
  },
  RadarChart: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      data: z.array(z.record(z.string(), z.unknown())),
      angleKey: z.string(),
      series: chartSeriesSchema,
    }),
    description:
      "Shadcn/Recharts radar chart for multi-dimensional comparisons.",
  },
};

const chatUIActions = {
  sendChatMessage: {
    params: z.object({
      message: z.string().min(1).max(4000),
    }),
    description:
      "Send a follow-up message into the active chat conversation (for example from a Button click).",
  },
};

const workflowGateUIActions = {
  ...chatUIActions,
  submitWorkflowInput: {
    params: z.object({
      decision: z.enum(["approve", "reject"]).optional(),
      label: z.string().optional(),
    }),
    description:
      "Submit the current interactive UI form state at a paused workflow review gate with an approve or reject decision.",
  },
};

/**
 * Declarative UI catalog mapped 1:1 to local Shadcn UI primitives and Recharts
 * wrappers. Isolates `@json-render/core` schema definitions inside `lib/generative-ui/`.
 */
export const generativeUICatalog = defineCatalog(schema, {
  components: generativeUIComponents,
  actions: workflowGateUIActions,
});

// Separate prompt catalog keeps `submitWorkflowInput` out of chat and non-gate workflow prompts.
const chatPromptCatalog = defineCatalog(schema, {
  components: generativeUIComponents,
  actions: chatUIActions,
});

const WORKFLOW_NO_CHAT_ACTION_RULE =
  "IMPORTANT (Workflow context): Do NOT use the `sendChatMessage` action in workflow UI outputs — workflows do not support follow-up chat messages.";

const WORKFLOW_SUBMIT_GATE_RULE =
  'IMPORTANT (Interactive Review Gate): This step pauses for human input after execution. Wire submit buttons using `on.press: { action: "submitWorkflowInput", params: { decision: "approve" } }` (or `"reject"`). Submitting sends the live bound form state to downstream nodes via `{{step.userInput.<key>}}`.';

let cachedInteractiveUiPrompt: string | null = null;

/**
 * Returns the memoized system prompt instructions for Interactive UI generation.
 * Memoized because `catalog.prompt()` is deterministic and called on every chat turn
 * and context-token calculation.
 */
export function getInteractiveUiSystemPrompt(): string {
  if (cachedInteractiveUiPrompt !== null) {
    return cachedInteractiveUiPrompt;
  }

  const catalogPrompt = chatPromptCatalog.prompt({
    mode: "inline",
    customRules: [
      "Wrap inline UI specs in a fenced ```spec block alongside your Markdown prose.",
      "For large standalone dashboards, calculators, or multi-section tools, prefer calling manage_artifact with type 'ui' instead of an inline fence.",
      "Keep UI specs concise and under 150 elements.",
      'The value of /root MUST exactly match an element key defined under /elements/<rootKey> (e.g. if /root is "app", define /elements/app).',
      'Element objects ONLY have top-level keys: type, props, children, slots, visible, on, repeat, watch. Place all component props (direction, gap, label, min, max, value, etc.) inside "props", and place "children" at the element top level (never inside "props").',
      'In conditional $cond expressions, ALWAYS use "$then" and "$else" as siblings of "$cond" (with leading $), never "then" or "else".',
    ],
  });

  cachedInteractiveUiPrompt = [
    "## Interactive UI",
    "You can render interactive Shadcn UI widgets and charts inline using ```spec code fences (or in Canvas via manage_artifact with type 'ui').",
    catalogPrompt,
  ].join("\n\n");

  return cachedInteractiveUiPrompt;
}

/**
 * Wraps the memoized interactive UI system prompt with workflow-specific action rules.
 * `submitWorkflowInput` is documented only when the step pauses at an after-review gate.
 */
export function getWorkflowInteractiveUiSystemPrompt(options: {
  interactiveGate: boolean;
}): string {
  const sections = [
    getInteractiveUiSystemPrompt(),
    WORKFLOW_NO_CHAT_ACTION_RULE,
  ];
  if (options.interactiveGate) {
    sections.push(WORKFLOW_SUBMIT_GATE_RULE);
  }
  return sections.join("\n\n");
}
