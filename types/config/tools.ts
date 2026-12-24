import type { INTERNAL_TOOL_CATALOGUE } from "@/config/tools";

/**
 * Metadata for internal tools exposed as individual toggles in the chat Tool Picker.
 *
 * @author Maruf Bepary
 */
export interface PickerInternalTool {
  id: string;
  toolName: string;
  title: string;
  description: string;
  keywords: readonly string[];
}

/** Category of an internal tool, derived from the catalogue. */
export type InternalToolCategory =
  (typeof INTERNAL_TOOL_CATALOGUE)[number]["category"];
