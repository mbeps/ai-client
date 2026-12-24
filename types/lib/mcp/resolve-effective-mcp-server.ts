import type { userMcpServerInstall } from "@/drizzle/schemas/mcp-server-schema";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

export type EffectiveMcpServerResult =
  | {
      ok: true;
      isOwner: boolean;
      row: McpServerRow;
      installRow: typeof userMcpServerInstall.$inferSelect | null;
    }
  | { ok: false; reason: "not_found" | "disabled" };
