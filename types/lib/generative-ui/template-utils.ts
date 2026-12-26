import type { Spec } from "@json-render/core";

/** Draft metadata and default state derived from a UI spec for template creation. */
export interface DerivedUiTemplateDraft {
  name: string;
  description: string;
  defaultState: Record<string, unknown>;
}

/** Parsed reference to a saved UI template slug and optional state overrides. */
export interface ParsedTemplateRef {
  slug: string;
  state?: Record<string, unknown>;
}

/** Result of expanding a template reference into a renderable UI spec. */
export type ExpandTemplateResult =
  | { ok: true; spec: Spec }
  | { ok: false; error: string };
