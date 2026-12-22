import { z } from "zod";
import {
  FORBIDDEN_UI_STATE_KEYS,
  UI_TEMPLATE_DESCRIPTION_MAX_LENGTH,
  UI_TEMPLATE_NAME_MAX_LENGTH,
  UI_TEMPLATE_SLUG_REGEX,
} from "@/config/ui-templates";

/**
 * Validates a compact `{ "$use": "<slug>", "state"?: { ... } }` template reference.
 * `.strict()` rejects unexpected top-level keys so normal UI specs are never misclassified.
 */
export const uiTemplateRefSchema = z
  .object({
    $use: z.string().min(1).regex(UI_TEMPLATE_SLUG_REGEX),
    state: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const createUiTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Template name is required")
    .max(
      UI_TEMPLATE_NAME_MAX_LENGTH,
      `Template name must be at most ${UI_TEMPLATE_NAME_MAX_LENGTH} characters`,
    )
    .regex(
      UI_TEMPLATE_SLUG_REGEX,
      "Template name must contain only lowercase letters, numbers, and hyphens",
    ),
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(
      UI_TEMPLATE_DESCRIPTION_MAX_LENGTH,
      `Description must be at most ${UI_TEMPLATE_DESCRIPTION_MAX_LENGTH} characters`,
    ),
  spec: z.string().trim().min(1, "UI spec is required"),
  defaultState: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().default(true),
});

/**
 * Partial update schema omits defaulted fields before `.partial()` and re-adds
 * them as `.optional()` so absent keys never silently overwrite stored values.
 */
export const updateUiTemplateSchema = createUiTemplateSchema
  .omit({ defaultState: true, enabled: true })
  .partial()
  .extend({
    defaultState: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
  });

export type CreateUiTemplateInput = z.infer<typeof createUiTemplateSchema>;
export type UpdateUiTemplateInput = z.infer<typeof updateUiTemplateSchema>;

function scrubValue(value: unknown): unknown {
  if (typeof value === "string") return "";
  if (typeof value === "boolean") return false;
  if (typeof value === "number") return 0;
  if (Array.isArray(value)) return [];
  if (value !== null && typeof value === "object") {
    return scrubDefaultStateValues(value as Record<string, unknown>);
  }
  return null;
}

/**
 * Preserves the key shape of a spec's initial state while clearing concrete
 * values so personal data (emails, bodies, names) is not saved by default.
 */
export function scrubDefaultStateValues(
  state: Record<string, unknown>,
): Record<string, unknown> {
  const scrubbed: Record<string, unknown> = {};
  for (const key of Object.keys(state)) {
    if (FORBIDDEN_UI_STATE_KEYS.has(key)) continue;
    scrubbed[key] = scrubValue(state[key]);
  }
  return scrubbed;
}
