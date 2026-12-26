"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { toggleMcpServerFlag } from "@/lib/mcp/toggle-mcp-server-flag";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

/**
 * Toggles the enabled/disabled status of an MCP server or installed community server.
 * Flips the enabled boolean and returns the updated server state.
 * Disabling prevents the server from being used in chat or tool discovery.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param id - UUID of the MCP server or installation to toggle.
 * @returns Result containing updated MCP server record with toggled enabled status.
 * @author Maruf Bepary
 */
export const toggleMcpServer = defineAction(
  async (id: string): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();
    return toggleMcpServerFlag(session.user.id, id, "enabled");
  },
);
