import type { INSPECTABLE_RESOURCES } from "@/config/internal-tool-options";

/** All workspace resource types supported by `inspect_workspace`. */
/** Union of inspectable workspace resource identifiers. */
export type InspectableResource = (typeof INSPECTABLE_RESOURCES)[number];
