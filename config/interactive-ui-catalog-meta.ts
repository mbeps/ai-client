import { z } from "zod";
import { INTERACTIVE_UI_SAMPLE_SPECS } from "@/config/interactive-ui-previews";
import { generativeUICatalog } from "@/lib/generative-ui/catalog";
import type {
  InteractiveUICategory,
  InteractiveUiActionInfo,
  InteractiveUiComponentInfo,
  InteractiveUiPropInfo,
} from "@/types/config/interactive-ui-catalog-meta";

/** Union of component names registered in {@link generativeUICatalog}. */
type InteractiveUIComponentName =
  keyof typeof generativeUICatalog.data.components;

/** Display order for component categories in the interactive UI settings catalog. */
const CATEGORY_ORDER: readonly InteractiveUICategory[] = [
  "Layout",
  "Display & Data",
  "Inputs & Actions",
  "Charts",
];

/** Maps each catalog component name to its settings UI category. */
const CATEGORY_BY_COMPONENT: Record<
  InteractiveUIComponentName,
  InteractiveUICategory
> = {
  Stack: "Layout",
  Grid: "Layout",
  Card: "Layout",
  Separator: "Layout",
  Text: "Display & Data",
  Metric: "Display & Data",
  Badge: "Display & Data",
  Alert: "Display & Data",
  Progress: "Display & Data",
  DataTable: "Display & Data",
  Tabs: "Display & Data",
  Accordion: "Display & Data",
  Button: "Inputs & Actions",
  Input: "Inputs & Actions",
  Textarea: "Inputs & Actions",
  Select: "Inputs & Actions",
  Switch: "Inputs & Actions",
  Checkbox: "Inputs & Actions",
  Slider: "Inputs & Actions",
  AreaChart: "Charts",
  BarChart: "Charts",
  LineChart: "Charts",
  PieChart: "Charts",
  RadarChart: "Charts",
};

/**
 * Formats a JSON Schema property node as a readable TypeScript-style type string.
 *
 * @param schema - JSON Schema object produced by `z.toJSONSchema`
 * @returns Human-readable type description
 */
function formatSchemaType(schema: Record<string, unknown>): string {
  if (Array.isArray(schema.enum)) {
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf
      .map((branch) => formatSchemaType(branch as Record<string, unknown>))
      .join(" | ");
  }
  return Array.isArray(schema.type)
    ? schema.type.join(" | ")
    : String(schema.type);
}

/**
 * Extracts prop names, formatted types, and required flags from a Zod object schema.
 *
 * @param zodSchema - Zod schema describing component props or action parameters
 * @returns List of prop metadata entries for display
 */
function extractSchemaProps(zodSchema: z.ZodType): InteractiveUiPropInfo[] {
  const jsonSchema = z.toJSONSchema(zodSchema) as {
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  const required = new Set(jsonSchema.required ?? []);

  return Object.entries(jsonSchema.properties).map(([name, prop]) => ({
    name,
    type: formatSchemaType(prop),
    required: required.has(name),
  }));
}

/**
 * Groups all components from {@link generativeUICatalog} by UI category so
 * settings documentation stays in sync with the runtime catalog.
 */
export function groupInteractiveUiByCategory(): [
  InteractiveUICategory,
  InteractiveUiComponentInfo[],
][] {
  const grouped: Record<InteractiveUICategory, InteractiveUiComponentInfo[]> = {
    Layout: [],
    "Display & Data": [],
    "Inputs & Actions": [],
    Charts: [],
  };

  for (const [name, definition] of Object.entries(
    generativeUICatalog.data.components,
  )) {
    const componentName = name as InteractiveUIComponentName;
    const category = CATEGORY_BY_COMPONENT[componentName];
    grouped[category].push({
      name: componentName,
      description: definition.description,
      slots: "slots" in definition ? [...definition.slots] : [],
      props: extractSchemaProps(definition.props),
      sampleSpec: INTERACTIVE_UI_SAMPLE_SPECS[componentName],
    });
  }

  return CATEGORY_ORDER.map((category) => [category, grouped[category]]);
}

/**
 * Lists all actions registered in {@link generativeUICatalog} with their
 * derived parameter shapes.
 */
export function getInteractiveUiActions(): InteractiveUiActionInfo[] {
  return Object.entries(generativeUICatalog.data.actions).map(
    ([name, definition]) => ({
      name,
      description: definition.description,
      params: extractSchemaProps(definition.params),
    }),
  );
}
