import type { generativeUICatalog } from "@/lib/generative-ui/catalog";

/** Union of component names registered in {@link generativeUICatalog}. */
type InteractiveUIComponentName =
  keyof typeof generativeUICatalog.data.components;

/**
 * Serializes a minimal generative UI element tree to a pretty-printed JSON spec.
 * Normalizes leaf elements by defaulting missing `children` arrays to `[]`.
 *
 * @param root - Key of the root element in `elements`
 * @param elements - Element definitions keyed by element ID
 * @param state - Optional initial state map bound by interactive inputs
 * @returns Formatted JSON string suitable for preview rendering
 */
const toSpec = (
  root: string,
  elements: Record<string, Record<string, unknown>>,
  state?: Record<string, unknown>,
): string => {
  const normalized = Object.fromEntries(
    Object.entries(elements).map(([key, el]) => [
      key,
      "children" in el ? el : { ...el, children: [] },
    ]),
  );
  return JSON.stringify(
    state
      ? { root, state, elements: normalized }
      : { root, elements: normalized },
    null,
    2,
  );
};

const SAMPLE_CHART_DATA = [
  { month: "Jan", desktop: 120, mobile: 80 },
  { month: "Feb", desktop: 185, mobile: 110 },
  { month: "Mar", desktop: 160, mobile: 145 },
];

const SAMPLE_CHART_SERIES = [
  { key: "desktop", label: "Desktop" },
  { key: "mobile", label: "Mobile" },
];

/**
 * Exhaustive sample specs for every component in {@link generativeUICatalog}.
 * Record keying ensures compile-time failure if a catalog component is added
 * without a corresponding preview spec.
 */
export const INTERACTIVE_UI_SAMPLE_SPECS: Record<
  InteractiveUIComponentName,
  string
> = {
  Stack: toSpec("stack", {
    stack: {
      type: "Stack",
      props: { direction: "horizontal", gap: "sm", align: "center" },
      children: ["b1", "b2"],
    },
    b1: { type: "Badge", props: { label: "First" } },
    b2: { type: "Badge", props: { label: "Second", variant: "secondary" } },
  }),
  Grid: toSpec("grid", {
    grid: {
      type: "Grid",
      props: { columns: 2, gap: "sm" },
      children: ["m1", "m2"],
    },
    m1: { type: "Metric", props: { label: "Users", value: "1,240" } },
    m2: { type: "Metric", props: { label: "Active", value: "84%" } },
  }),
  Card: toSpec("card", {
    card: {
      type: "Card",
      props: {
        title: "Summary",
        description: "Surface container for grouped content.",
      },
      children: ["body"],
    },
    body: {
      type: "Text",
      props: { content: "Nested elements render inside the card body." },
    },
  }),
  Separator: toSpec("wrap", {
    wrap: {
      type: "Stack",
      props: { direction: "vertical", gap: "sm" },
      children: ["top", "sep", "bottom"],
    },
    top: { type: "Text", props: { content: "Above divider" } },
    sep: { type: "Separator", props: { orientation: "horizontal" } },
    bottom: { type: "Text", props: { content: "Below divider" } },
  }),
  Text: toSpec("text", {
    text: {
      type: "Text",
      props: { content: "Interactive UI heading preview", variant: "heading" },
    },
  }),
  Metric: toSpec("metric", {
    metric: {
      type: "Metric",
      props: {
        label: "Monthly Revenue",
        value: "$14,200",
        change: "+12.4%",
        trend: "up",
      },
    },
  }),
  Badge: toSpec("wrap", {
    wrap: {
      type: "Stack",
      props: { direction: "horizontal", gap: "sm", wrap: true },
      children: ["d", "s", "o", "x"],
    },
    d: { type: "Badge", props: { label: "Default", variant: "default" } },
    s: { type: "Badge", props: { label: "Secondary", variant: "secondary" } },
    o: { type: "Badge", props: { label: "Outline", variant: "outline" } },
    x: {
      type: "Badge",
      props: { label: "Destructive", variant: "destructive" },
    },
  }),
  Alert: toSpec("alert", {
    alert: {
      type: "Alert",
      props: {
        title: "Heads up",
        description: "Use alerts for callouts and notices.",
      },
    },
  }),
  Progress: toSpec("progress", {
    progress: {
      type: "Progress",
      props: { value: 68, label: "Indexing documents", showValue: true },
    },
  }),
  DataTable: toSpec("table", {
    table: {
      type: "DataTable",
      props: {
        columns: [
          { key: "name", label: "Model", sortable: true },
          { key: "latency", label: "Latency (ms)", sortable: true },
        ],
        data: [
          { name: "gpt-4o-mini", latency: 320 },
          { name: "claude-sonnet", latency: 540 },
          { name: "gemini-flash", latency: 290 },
        ],
        searchable: true,
        pageSize: 5,
      },
    },
  }),
  Tabs: toSpec("tabs", {
    tabs: {
      type: "Tabs",
      props: {
        tabs: [
          { value: "overview", label: "Overview" },
          { value: "details", label: "Details" },
        ],
        defaultValue: "overview",
      },
      children: ["p1", "p2"],
    },
    p1: { type: "Text", props: { content: "First tab content." } },
    p2: { type: "Text", props: { content: "Second tab content." } },
  }),
  Accordion: toSpec("acc", {
    acc: {
      type: "Accordion",
      props: {
        type: "single",
        items: [
          {
            value: "q1",
            title: "What is Interactive UI?",
            content: "Declarative Shadcn components rendered from JSON specs.",
          },
          {
            value: "q2",
            title: "Where can it render?",
            content: "Inline in chat messages or inside the Canvas panel.",
          },
        ],
      },
    },
  }),
  Button: toSpec("btn", {
    btn: {
      type: "Button",
      props: { label: "Send follow-up", variant: "default" },
      on: {
        press: {
          action: "sendChatMessage",
          params: { message: "Explain this result further." },
        },
      },
    },
  }),
  Input: toSpec(
    "input",
    {
      input: {
        type: "Input",
        props: {
          label: "Query",
          placeholder: "Type something...",
          value: { $bindState: "/query" },
        },
      },
    },
    { query: "" },
  ),
  Textarea: toSpec(
    "textarea",
    {
      textarea: {
        type: "Textarea",
        props: {
          label: "Notes",
          placeholder: "Add notes...",
          rows: 3,
          value: { $bindState: "/notes" },
        },
      },
    },
    { notes: "" },
  ),
  Select: toSpec(
    "select",
    {
      select: {
        type: "Select",
        props: {
          label: "Region",
          placeholder: "Choose a region",
          options: [
            { label: "US East", value: "us-east" },
            { label: "EU West", value: "eu-west" },
          ],
          value: { $bindState: "/region" },
        },
      },
    },
    { region: "us-east" },
  ),
  Switch: toSpec(
    "sw",
    {
      sw: {
        type: "Switch",
        props: {
          label: "Enable alerts",
          description: "Notify on threshold changes.",
          checked: { $bindState: "/alerts" },
        },
      },
    },
    { alerts: true },
  ),
  Checkbox: toSpec(
    "cb",
    {
      cb: {
        type: "Checkbox",
        props: {
          label: "Include archived items",
          checked: { $bindState: "/archived" },
        },
      },
    },
    { archived: false },
  ),
  Slider: toSpec(
    "slider",
    {
      slider: {
        type: "Slider",
        props: {
          label: "Temperature",
          min: 0,
          max: 1,
          step: 0.1,
          value: { $bindState: "/temperature" },
        },
      },
    },
    { temperature: 0.7 },
  ),
  AreaChart: toSpec("chart", {
    chart: {
      type: "AreaChart",
      props: {
        title: "Traffic",
        xKey: "month",
        data: SAMPLE_CHART_DATA,
        series: SAMPLE_CHART_SERIES,
      },
    },
  }),
  BarChart: toSpec("chart", {
    chart: {
      type: "BarChart",
      props: {
        title: "Usage",
        xKey: "month",
        data: SAMPLE_CHART_DATA,
        series: SAMPLE_CHART_SERIES,
      },
    },
  }),
  LineChart: toSpec("chart", {
    chart: {
      type: "LineChart",
      props: {
        title: "Trend",
        xKey: "month",
        data: SAMPLE_CHART_DATA,
        series: SAMPLE_CHART_SERIES,
      },
    },
  }),
  PieChart: toSpec("chart", {
    chart: {
      type: "PieChart",
      props: {
        title: "Breakdown",
        nameKey: "channel",
        valueKey: "share",
        donut: true,
        data: [
          { channel: "Web", share: 55 },
          { channel: "Mobile", share: 30 },
          { channel: "API", share: 15 },
        ],
      },
    },
  }),
  RadarChart: toSpec("chart", {
    chart: {
      type: "RadarChart",
      props: {
        title: "Benchmark",
        angleKey: "metric",
        data: [
          { metric: "Speed", score: 88 },
          { metric: "Accuracy", score: 94 },
          { metric: "Cost", score: 76 },
        ],
        series: [{ key: "score", label: "Score" }],
      },
    },
  }),
};
