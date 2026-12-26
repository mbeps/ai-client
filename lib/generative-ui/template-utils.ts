import type { Spec } from "@json-render/core";
import {
  FORBIDDEN_UI_STATE_KEYS,
  MAX_UI_TEMPLATE_CATALOG_CHARS,
  MAX_UI_TEMPLATE_CATALOG_ITEMS,
  UI_TEMPLATE_DESCRIPTION_MAX_LENGTH,
  UI_TEMPLATE_NAME_MAX_LENGTH,
} from "@/config/ui-templates";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";
import {
  scrubDefaultStateValues,
  uiTemplateRefSchema,
} from "@/schemas/ui-template/ui-template-schema";
import type {
  DerivedUiTemplateDraft,
  ExpandTemplateResult,
  ParsedTemplateRef,
} from "@/types/lib/generative-ui/template-utils";
import type { UiTemplateSummary } from "@/types/ui-template/ui-template";

const TITLE_PROP_KEYS = ["title", "heading", "label", "caption"] as const;

/** Recursively removes forbidden prototype-pollution keys from arrays and objects. */
function stripForbiddenKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripForbiddenKeysDeep);
  }
  if (typeof value === "object" && value !== null) {
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_UI_STATE_KEYS.has(key)) continue;
      clean[key] = stripForbiddenKeysDeep(
        (value as Record<string, unknown>)[key],
      );
    }
    return clean;
  }
  return value;
}

/**
 * Recursively strips forbidden prototype-pollution keys (`__proto__`, `constructor`, `prototype`)
 * from an untrusted UI state record before persisting or forwarding across workflow boundaries.
 */
export function sanitizeUiStateRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return stripForbiddenKeysDeep(record) as Record<string, unknown>;
}

/**
 * Strips forbidden prototype-pollution keys and returns a clean own-property record.
 */
function sanitizeOwnKeys(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_UI_STATE_KEYS.has(key)) continue;
    clean[key] = record[key];
  }
  return clean;
}

/**
 * Parses a raw fenced spec string to check if it is a compact
 * `{ "$use": "<slug>", "state"?: { ... } }` template reference.
 * Returns `null` for normal UI specs, invalid JSON, or malformed references.
 */
export function parseTemplateRef(raw: string): ParsedTemplateRef | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  const validated = uiTemplateRefSchema.safeParse(parsed);
  if (!validated.success) {
    return null;
  }

  return {
    slug: validated.data.$use,
    state: validated.data.state
      ? sanitizeOwnKeys(validated.data.state)
      : undefined,
  };
}

/**
 * Computes a deterministic browser-safe FNV-1a 32-bit hex digest of the trimmed
 * raw fence body. Used as the key in `message.metadata.uiSnapshots` so lookup
 * never depends on markdown AST fence ordering.
 */
export function hashUiSpecFence(rawSpec: string): string {
  const normalized = rawSpec.trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `ui_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Merges template defaultState with per-call overrides while blocking prototype
 * pollution keys. When `defaultState` declares keys, overrides are restricted to
 * those declared own keys so unexpected payloads cannot inject arbitrary state.
 */
export function mergeTemplateState(
  defaultState: Record<string, unknown>,
  overrideState?: Record<string, unknown>,
): Record<string, unknown> {
  const safeDefaults = sanitizeOwnKeys(defaultState);
  if (!overrideState) {
    return safeDefaults;
  }

  const safeOverrides = sanitizeOwnKeys(overrideState);
  const declaredKeys = Object.keys(safeDefaults);
  const restrictToDeclared = declaredKeys.length > 0;
  const merged: Record<string, unknown> = { ...safeDefaults };

  for (const key of Object.keys(safeOverrides)) {
    if (restrictToDeclared && !Object.hasOwn(safeDefaults, key)) {
      continue;
    }
    merged[key] = safeOverrides[key];
  }

  return merged;
}

/**
 * Validates and expands a stored template spec with merged state.
 * Rejects templates whose own spec is a `$use` reference so expansion stays O(1).
 */
export function expandTemplateSpec(
  templateSpec: string,
  defaultState: Record<string, unknown>,
  overrideState?: Record<string, unknown>,
): ExpandTemplateResult {
  if (parseTemplateRef(templateSpec) !== null) {
    return {
      ok: false,
      error: "Stored UI template cannot reference another template ($use)",
    };
  }

  const parsed = parseGenerativeUISpec(templateSpec);
  if (!parsed.ok) {
    return parsed;
  }

  const state = mergeTemplateState(defaultState, overrideState);
  const hasState = Object.keys(state).length > 0;

  return {
    ok: true,
    spec: hasState ? { ...parsed.spec, state } : parsed.spec,
  };
}

/** Returns a human-readable type label (`"array"`, `"null"`, or `typeof value`). */
function describeValueType(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

/**
 * Formats a compact parameter summary for Tier 1 system prompt catalog injection
 * (e.g. `to (string), subject (string), body (string)`).
 */
export function extractStateKeySummary(
  defaultState: Record<string, unknown>,
): string {
  const keys = Object.keys(defaultState).filter(
    (key) => !FORBIDDEN_UI_STATE_KEYS.has(key),
  );
  if (keys.length === 0) {
    return "none";
  }
  return keys
    .map((k) => `${k} (${describeValueType(defaultState[k])})`)
    .join(", ");
}

/** Escapes `&`, `<`, and `>` characters for safe inclusion in XML text nodes. */
function escapeXmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Formats enabled UI templates into a bounded `<available_ui_templates>` XML
 * catalog block for Tier 1 system prompt injection. Caps both item count and
 * total character budget to prevent prompt bloat.
 */
export function formatUiTemplateCatalog(
  templates: readonly UiTemplateSummary[],
  supportsTools = false,
): string {
  if (templates.length === 0) {
    return "";
  }

  const limited = templates.slice(0, MAX_UI_TEMPLATE_CATALOG_ITEMS);
  const entries: string[] = [];
  let charCount = 0;

  for (const tpl of limited) {
    const stateSummary = extractStateKeySummary(tpl.defaultState);
    const entry = [
      "  <template>",
      `    <name>${escapeXmlText(tpl.name)}</name>`,
      `    <description>${escapeXmlText(tpl.description)}</description>`,
      `    <stateKeys>${escapeXmlText(stateSummary)}</stateKeys>`,
      "  </template>",
    ].join("\n");

    const addedChars = entries.length > 0 ? entry.length + 1 : entry.length;
    if (charCount + addedChars > MAX_UI_TEMPLATE_CATALOG_CHARS) {
      break;
    }

    entries.push(entry);
    charCount += addedChars;
  }

  if (entries.length === 0) {
    return "";
  }

  const toolHint = supportsTools
    ? " Call `load_ui_template` with the template name only when you need to inspect its full layout, valid options, or customize it."
    : "";

  return [
    "### Saved UI Templates",
    'To instantiate a saved template without rewriting its full layout, emit a compact ```spec block containing `{ "$use": "<name>", "state": { ... } }`.',
    `Use only the listed state keys.${toolHint}`,
    "",
    "<available_ui_templates>",
    entries.join("\n"),
    "</available_ui_templates>",
  ].join("\n");
}

/** Converts a title string into a lowercase, length-bounded URL/template slug. */
function slugifyTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, UI_TEMPLATE_NAME_MAX_LENGTH)
    .replace(/-+$/, "");
}

/**
 * Appends the 8-hex suffix of a `hashUiSpecFence` digest to a base slug while
 * keeping the result within `UI_TEMPLATE_NAME_MAX_LENGTH` and free of trailing hyphens.
 */
export function appendSlugHashSuffix(baseSlug: string, hash: string): string {
  const shortHash = hash.replace(/^ui_/, "");
  const cleanBase = slugifyTitle(baseSlug);
  if (!cleanBase) return `ui-${shortHash}`;
  const maxBaseLength = UI_TEMPLATE_NAME_MAX_LENGTH - shortHash.length - 1;
  const trimmedBase = cleanBase.slice(0, maxBaseLength).replace(/-+$/, "");
  return `${trimmedBase}-${shortHash}`;
}

/** Extracts the first non-empty title-like prop from a spec element, or `null`. */
function readElementTitle(element: Spec["elements"][string]): string | null {
  const props = element.props as Record<string, unknown>;
  for (const key of TITLE_PROP_KEYS) {
    const raw = props[key];
    if (typeof raw === "string" && raw.trim().length > 0) return raw.trim();
  }
  return null;
}

/** Returns the root element followed by its direct child elements present in the spec. */
function collectRootAndChildren(spec: Spec): Spec["elements"][string][] {
  const root = spec.elements[spec.root];
  const collected = [root];
  for (const childKey of root.children ?? []) {
    const child = spec.elements[childKey];
    if (child) collected.push(child);
  }
  return collected;
}

/**
 * Deterministically derives a template slug, bounded description, and scrubbed
 * `defaultState` from a raw `@json-render` spec for 1-click saving.
 * Returns `null` for invalid specs or existing `$use` references.
 */
export function deriveUiTemplateDraft(
  rawSpec: string,
): DerivedUiTemplateDraft | null {
  if (parseTemplateRef(rawSpec) !== null) return null;
  const parsed = parseGenerativeUISpec(rawSpec);
  if (!parsed.ok) return null;

  const defaultState = scrubDefaultStateValues(parsed.spec.state ?? {});
  const elements = collectRootAndChildren(parsed.spec);
  const title =
    elements.map(readElementTitle).find((t): t is string => t !== null) ?? null;
  const fallbackSlug = hashUiSpecFence(rawSpec).replace("_", "-");
  const name = (title && slugifyTitle(title)) || fallbackSlug;
  const uniqueTypes = [...new Set(elements.map((el) => el.type))].slice(0, 4);
  const label = title ? `"${title}"` : uniqueTypes.join(", ");
  const hasState = Object.keys(defaultState).length > 0;
  const stateSuffix = hasState
    ? ` (state: ${extractStateKeySummary(defaultState)})`
    : "";
  const description = `Reusable ${label} UI layout${stateSuffix}`.slice(
    0,
    UI_TEMPLATE_DESCRIPTION_MAX_LENGTH,
  );

  return { name, description, defaultState };
}
