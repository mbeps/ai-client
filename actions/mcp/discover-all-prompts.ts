"use server";

import { MCP_SETTINGS } from "@/config/mcp";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { discoverServerPromptsOnly } from "@/lib/mcp/discover-tools-and-resources";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";

const log = getLogger(["app", "actions", "mcp"]);

/**
 * Discovers prompts from all enabled MCP servers (user-owned or installed public)
 * with bounded concurrency (`PROMPT_DISCOVERY_CONCURRENCY`).
 * Per-server failures are logged without blocking other servers.
 *
 * @returns Usable prompts and the failed server count, or a failure if none responded
 * @author Maruf Bepary
 */
export const discoverAllPrompts = defineAction(async () => {
  const session = await requireSession();
  const serversToQuery = await loadUserEnabledMcpServers(session.user.id);

  const allPrompts: DiscoveredPrompt[] = [];
  let failedCount = 0;
  const concurrency = MCP_SETTINGS.PROMPT_DISCOVERY_CONCURRENCY;

  for (let i = 0; i < serversToQuery.length; i += concurrency) {
    const batch = serversToQuery.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map(discoverServerPromptsOnly),
    );
    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        allPrompts.push(...result.value);
      } else {
        failedCount++;
      }
    }
  }
  if (failedCount > 0) {
    log.warn("Prompt discovery failed on {failedCount} MCP servers", {
      failedCount,
    });
    if (failedCount === serversToQuery.length) {
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "MCP prompt discovery is unavailable",
      });
    }
  }
  return ok({ prompts: allPrompts, failedCount });
});
