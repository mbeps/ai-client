import type { userMcpServerInstall } from "@/drizzle/schemas/mcp-server-schema";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/** Result of resolving the effective MCP server configuration and install record for a user. */
export type EffectiveMcpServerResult =
  | {
      ok: true;
      isOwner: boolean;
      row: McpServerRow;
      installRow: typeof userMcpServerInstall.$inferSelect | null;
    }
  | { ok: false; reason: "not_found" | "disabled" };
