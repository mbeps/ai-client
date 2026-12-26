import type { RESOURCE_KINDS } from "@/config/permissions";

/** Shareable resource type recognized by the access-control layer. */
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
