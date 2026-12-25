import type { ACTIONS } from "@/config/permissions";

export type Action = (typeof ACTIONS)[number];
