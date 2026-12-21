import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

export type EffectiveMcpServerResult =
  | {
      ok: true;
      isOwner: boolean;
      row: McpServerRow;
      installRow: typeof userMcpServerInstall.$inferSelect | null;
    }
  | { ok: false; reason: "not_found" | "disabled" };

/**
 * Resolves an MCP server for `userId` with strict tenant isolation.
 * - Owners can access their own server when enabled.
 * - Non-owners can ONLY access public servers they have installed (`installRow`),
 *   when BOTH the source server and the user's install are enabled.
 * - Non-owner `headers`, `oauthClientId`, and `oauthClientSecret` are strictly
 *   isolated to `installRow` (never falling back to the publisher's credentials).
 */
export async function resolveEffectiveMcpServerRow(
  serverId: string,
  userId: string,
): Promise<EffectiveMcpServerResult> {
  const [row, installRow] = await Promise.all([
    db
      .select()
      .from(mcpServer)
      .where(eq(mcpServer.id, serverId))
      .then((rows) => rows[0] ?? null),
    db
      .select()
      .from(userMcpServerInstall)
      .where(
        and(
          eq(userMcpServerInstall.userId, userId),
          eq(userMcpServerInstall.serverId, serverId),
        ),
      )
      .then((rows) => rows[0] ?? null),
  ]);

  if (!row) {
    return { ok: false, reason: "not_found" };
  }

  const isOwner = row.userId === userId;
  if (!isOwner && (!row.isPublic || !installRow)) {
    return { ok: false, reason: "not_found" };
  }

  if (!row.enabled || (!isOwner && !installRow?.enabled)) {
    return { ok: false, reason: "disabled" };
  }

  if (isOwner) {
    return { ok: true, isOwner: true, row, installRow };
  }

  const effectiveRow: McpServerRow = {
    ...row,
    headers: installRow!.headers,
    oauthClientId: installRow!.oauthClientId,
    oauthClientSecret: installRow!.oauthClientSecret,
    enabled: true,
    alwaysOn: installRow!.alwaysOn,
    isPublic: false,
    autoApprovedTools: installRow!.autoApprovedTools ?? [],
    blockedTools: installRow!.blockedTools ?? [],
    isInstalled: true,
    installId: installRow!.id,
  };

  return { ok: true, isOwner: false, row: effectiveRow, installRow };
}

/**
 * Redacts sensitive fields (`headers`, `oauthClientSecret`) on an MCP server row
 * before returning it from Server Actions to the client.
 */
export function redactMcpServerRow<
  T extends { headers?: string | null; oauthClientSecret?: string | null },
>(row: T): T {
  return {
    ...row,
    headers: row.headers ? "[REDACTED]" : null,
    oauthClientSecret: row.oauthClientSecret ? "[REDACTED]" : null,
  };
}
