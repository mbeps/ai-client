import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import { isSpreadsheetMutationTool } from "@/lib/workflows/is-spreadsheet-mutation-tool";

const READ_ONLY_TOOL_PREFIXES = [
  "read_",
  "get_",
  "list_",
  "inspect_",
  "describe_",
  "search_",
  "find_",
  "check_",
  "validate_",
  "download_",
  "summarize_",
  "summary_",
  "analyze_",
  "analyse_",
  "extract_",
  "parse_",
  "view_",
  "show_",
  "count_",
  "query_",
  "fetch_",
  "crawl_",
  "scrape_",
  "browse_",
  "web_",
];

const STAGING_TOOL_PATTERNS = new Set([
  "upload_file",
  "upload_workbook",
  "load_file",
  "load_workbook",
  "open_file",
  "open_workbook",
  "import_file",
  "stage_file",
  "ingest_file",
]);

const INTERNAL_NON_PRODUCER_TOOLS = new Set([
  ...INTERNAL_TOOL_NAMES,
  "create_skill",
  "update_skill",
  "write_skill_file",
  "read_skill_file",
  "delete_skill_file",
]);

const PRODUCER_MUTATION_PREFIXES = [
  "create_",
  "write_",
  "generate_",
  "build_",
  "export_",
  "save_",
  "convert_",
  "render_",
  "make_",
  "add_",
  "insert_",
  "update_",
  "modify_",
  "edit_",
  "delete_",
  "remove_",
  "clear_",
  "format_",
  "apply_",
  "set_",
  "append_",
  "merge_",
  "unmerge_",
  "rename_",
  "copy_",
  "sort_",
  "transform_",
  "fill_",
  "replace_",
  "patch_",
  "compile_",
];

const PRODUCER_MUTATION_SUBSTRINGS = ["mutat", "generat", "builder"];

/**
 * Returns true when a tool name begins with a read-only prefix.
 */
function isReadOnlyTool(toolName: string): boolean {
  const lower = toolName.toLowerCase();
  return READ_ONLY_TOOL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Checks if a tool name indicates an input-staging operation (e.g. upload or load).
 * Staging tools prepare existing user files on a remote server and must not trigger
 * fallback downloads on their own.
 */
export function isStagingTool(toolName: string): boolean {
  const lower = toolName.toLowerCase();
  return STAGING_TOOL_PATTERNS.has(lower) || lower.startsWith("upload_");
}

/**
 * Checks if a tool name belongs to an internal non-producer tool.
 */
export function isInternalNonProducerTool(toolName: string): boolean {
  const lower = toolName.toLowerCase();
  return (
    INTERNAL_NON_PRODUCER_TOOLS.has(lower) || lower.startsWith("scratchpad_")
  );
}

/**
 * Checks if a tool name represents a file-producing or file-mutating operation
 * eligible for fallback download extraction.
 */
export function isFileProducerOrMutationTool(toolName: string): boolean {
  if (
    isReadOnlyTool(toolName) ||
    isStagingTool(toolName) ||
    isInternalNonProducerTool(toolName)
  ) {
    return false;
  }

  const lower = toolName.toLowerCase();
  if (isSpreadsheetMutationTool(lower)) {
    return true;
  }

  if (PRODUCER_MUTATION_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }

  return PRODUCER_MUTATION_SUBSTRINGS.some((sub) => lower.includes(sub));
}

/**
 * Checks if a tool execution result represents an error payload.
 */
export function isToolErrorResult(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const obj = result as Record<string, unknown>;
  return Boolean(obj.error) || obj.isError === true;
}
