import type { Spec } from "@json-render/core";

export interface DerivedUiTemplateDraft {
  name: string;
  description: string;
  defaultState: Record<string, unknown>;
}

export interface ParsedTemplateRef {
  slug: string;
  state?: Record<string, unknown>;
}

export type ExpandTemplateResult =
  | { ok: true; spec: Spec }
  | { ok: false; error: string };
