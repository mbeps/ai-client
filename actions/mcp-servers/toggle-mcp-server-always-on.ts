"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { toggleMcpServerFlag } from "@/lib/mcp/toggle-mcp-server-flag";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

/**
 * Toggles the per-user `alwaysOn` default for an owned MCP server or installed
 * community server. Always-on connectors are automatically enabled for new and
 * unconfigured chats (unless overridden by an assistant/project `tools` list).
 *
 * @param id - UUID of the MCP server or installation to toggle.
 * @returns Result containing updated MCP server record with toggled `alwaysOn` status.
 */
export const toggleMcpServerAlwaysOn = defineAction(
  async (id: string): Promise<Result<McpServerRow, CommonError>> => {
    const session = await requireSession();
    return toggleMcpServerFlag(session.user.id, id, "alwaysOn");
  },
);
