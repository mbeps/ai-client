import type { ACTIONS } from "@/config/permissions";

/** Permission action checked by the sharing access-control layer. */
export type Action = (typeof ACTIONS)[number];
