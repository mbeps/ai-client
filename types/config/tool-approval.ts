import type { ToolPermissionMode } from "@/types/tool/approval";

/**
 * Options for resolving per-tool execution approval policy.
 */
export interface BuildToolApprovalOptions {
  /** Per-user overrides for internal tools loaded from `user_settings`. */
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  /** Per-MCP-server allowlists keyed by `serverId`. */
  autoApprovedMcpToolsByServer?: Record<string, readonly string[] | undefined>;
  /** Per-MCP-server blocklists keyed by `serverId`. */
  blockedMcpToolsByServer?: Record<string, readonly string[] | undefined>;
  /** Map from runtime tool name to MCP `serverId`. */
  toolServerIdMap?: Record<string, string | undefined>;
  /** Map from sanitised/suffixed runtime tool name to raw MCP tool name. */
  toolRawNameMap?: Record<string, string | undefined>;
}
