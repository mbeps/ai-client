import type { ROLES } from "@/config/permissions";

/** Role a user holds on a resource; `owner` is implicit and never stored. */
export type Role = (typeof ROLES)[number] | "owner";
