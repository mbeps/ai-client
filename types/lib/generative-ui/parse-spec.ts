import type { Spec } from "@json-render/core";

/** Result of parsing a raw generative UI spec string. */
export type ParseSpecResult =
  | { ok: true; spec: Spec }
  | { ok: false; error: string };
