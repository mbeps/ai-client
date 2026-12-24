import type { Spec } from "@json-render/core";

export type ParseSpecResult =
  | { ok: true; spec: Spec }
  | { ok: false; error: string };
