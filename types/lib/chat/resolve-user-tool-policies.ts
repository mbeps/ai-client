import type { ToolPermissionMode } from "@/types/tool/approval";

/** Minimal MCP server shape needed to compute tool approval and block policies. */
export interface McpToolPolicyServer {
  id?: string;
  autoApprovedTools?: string[];
  blockedTools?: string[];
}

/** Resolved per-user internal tool overrides and per-server MCP tool policy maps. */
export interface UserToolPolicies {
  internalToolOverrides: Record<string, ToolPermissionMode>;
  autoApprovedMcpToolsByServer: Record<string, string[]>;
  blockedMcpToolsByServer: Record<string, string[]>;
}

/** Parameters for `resolveUserToolPolicies`. */
export interface ResolveUserToolPoliciesParams {
  /** Acting user whose tool policies are enforced. */
  userId: string;
  /** Optional pre-loaded user settings row to skip an extra DB query. */
  userSettings?: { internalToolApprovals?: string | null } | null;
  servers?: McpToolPolicyServer[];
  subagentServers?: McpToolPolicyServer[];
}
