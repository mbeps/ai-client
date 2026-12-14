"use server";

import { MCP_SETTINGS } from "@/config/mcp";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { discoverServerPromptsOnly } from "@/lib/mcp/discover-tools-and-resources";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp"]);

/**
 * Discovers prompts from all enabled MCP servers (user-owned or installed public)
 * with bounded concurrency (`PROMPT_DISCOVERY_CONCURRENCY`).
 * Per-server failures are logged without blocking other servers.
 *
 * @returns Result containing array of DiscoveredPrompt; empty array if no servers enabled or all fail
 * @author Maruf Bepary
 */
export const discoverAllPrompts = defineAction(
  async (): Promise<Result<DiscoveredPrompt[], CommonError>> => {
    const session = await requireSession();
    const serversToQuery = await loadUserEnabledMcpServers(session.user.id);

    const allPrompts: DiscoveredPrompt[] = [];
    const concurrency = MCP_SETTINGS.PROMPT_DISCOVERY_CONCURRENCY;

    for (let i = 0; i < serversToQuery.length; i += concurrency) {
      const batch = serversToQuery.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        batch.map(async (serverConfig) => {
          try {
            return await discoverServerPromptsOnly(serverConfig);
          } catch (e) {
            log.error(
              "Failed to discover prompts for server {serverName}: {error}",
              {
                serverName: serverConfig.name,
                error: e instanceof Error ? e.message : String(e),
                userId: session.user.id,
              },
            );
            return [];
          }
        }),
      );

      for (const prompts of batchResults) {
        allPrompts.push(...prompts);
      }
    }

    return ok(allPrompts);
  },
);
