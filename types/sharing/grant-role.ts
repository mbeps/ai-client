import type { ROLES } from "@/config/permissions";

/** Role that can be stored in a `*_share` grant row (excludes the implicit owner). */
export type GrantRole = (typeof ROLES)[number];
