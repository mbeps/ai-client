const PREFERRED_DOWNLOAD_TOOLS = [
  "download_file",
  "download",
  "get_file",
  "export_file",
  "read_file",
  "get_file_content",
  "fetch_file",
] as const;

const DOWNLOAD_TOOL_PATTERN = /download|export|get_file/i;

/**
 * Resolves the highest-priority download tool name from a list of available tool names.
 *
 * @param toolNames - Candidate tool names available on an MCP server or step
 * @returns Matching tool name, or null if none match
 */
export function resolveDownloadToolName(
  toolNames: readonly string[],
): string | null {
  for (const preferred of PREFERRED_DOWNLOAD_TOOLS) {
    if (toolNames.includes(preferred)) {
      return preferred;
    }
  }

  return toolNames.find((name) => DOWNLOAD_TOOL_PATTERN.test(name)) ?? null;
}
