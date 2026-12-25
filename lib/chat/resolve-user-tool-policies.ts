import { parseInternalToolApprovals } from "@/config/tool-approval";
import { buildMcpToolPolicyMaps } from "@/lib/inngest/chat-response/build-mcp-tool-policy-maps";
import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";
import type {
  ResolveUserToolPoliciesParams,
  UserToolPolicies,
} from "@/types/lib/chat/resolve-user-tool-policies";

/**
 * Resolves effective internal tool overrides and per-server MCP allow/block
 * policy maps for the acting user. Reuses pre-loaded `userSettings` when
 * supplied (e.g. from Chat execution context) to avoid redundant DB lookups.
 */
export async function resolveUserToolPolicies(
  params: ResolveUserToolPoliciesParams,
): Promise<UserToolPolicies> {
  const settings =
    params.userSettings !== undefined
      ? params.userSettings
      : await getUserSettingsByUserId(params.userId);
  const internalToolOverrides = parseInternalToolApprovals(
    settings?.internalToolApprovals,
  );
  const { autoApprovedMcpToolsByServer, blockedMcpToolsByServer } =
    buildMcpToolPolicyMaps(params.servers, params.subagentServers);

  return {
    internalToolOverrides,
    autoApprovedMcpToolsByServer,
    blockedMcpToolsByServer,
  };
}
