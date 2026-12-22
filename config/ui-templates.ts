/**
 * Hard limits for Saved UI Templates (reusable declarative `@json-render` specs).
 *
 * Kept in a zero-dependency leaf module so both server code and client UI
 * share identical bounds without pulling ORM or SDK modules into browser bundles.
 */

/** Maximum number of templates advertised in `<available_ui_templates>`. */
export const MAX_UI_TEMPLATE_CATALOG_ITEMS = 25;

/** Maximum total character budget for `<available_ui_templates>` XML block. */
export const MAX_UI_TEMPLATE_CATALOG_CHARS = 4_000;

/** Maximum character length returned by `load_ui_template` `toModelOutput`. */
export const MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS = 12_000;

/** Maximum number of recent assistant messages scanned for Recent UI discovery. */
export const MAX_RECENT_UI_SPECS_SCAN = 50;

/** Allowed slug format for template names (`lowercase letters, digits, hyphens`). */
export const UI_TEMPLATE_SLUG_REGEX = /^[a-z0-9-]+$/;

/** Maximum allowed length for a template slug. */
export const UI_TEMPLATE_NAME_MAX_LENGTH = 64;

/** Maximum allowed length for a template description. */
export const UI_TEMPLATE_DESCRIPTION_MAX_LENGTH = 300;

/** Prototype-pollution keys stripped whenever untrusted UI state or snapshot maps are copied. */
export const FORBIDDEN_UI_STATE_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);
