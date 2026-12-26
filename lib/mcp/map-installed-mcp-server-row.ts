import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/** Shared source MCP server fields joined with a user's installation record. */
interface InstalledMcpSource {
  id: string;
  userId: string;
  name: string;
  url: string;
  authType?: string | null;
  oauthScope?: string | null;
}

/** Per-user MCP server installation overrides and lifecycle timestamps. */
interface InstalledMcpInstall {
  id: string;
  headers?: string | null;
  enabled: boolean;
  alwaysOn: boolean;
  oauthClientId?: string | null;
  oauthClientSecret?: string | null;
  autoApprovedTools?: string[] | null;
  blockedTools?: string[] | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Projects a public MCP server joined with a subscriber's install record
 * into a redacted client-safe `McpServerRow`.
 */
export function mapInstalledMcpServerRow(
  source: InstalledMcpSource,
  install: InstalledMcpInstall,
  opts?: { oauthConnected?: boolean },
): McpServerRow {
  return redactMcpServerRow({
    id: source.id,
    userId: source.userId,
    name: source.name,
    url: source.url,
    headers: install.headers ?? null,
    enabled: install.enabled,
    alwaysOn: install.alwaysOn,
    // Subscribers cannot republish another user's public server.
    isPublic: false,
    authType: (source.authType as McpServerRow["authType"]) ?? "none",
    oauthClientId: install.oauthClientId ?? null,
    oauthClientSecret: install.oauthClientSecret ?? null,
    oauthScope: source.oauthScope ?? null,
    autoApprovedTools: install.autoApprovedTools ?? [],
    blockedTools: install.blockedTools ?? [],
    ...(opts?.oauthConnected !== undefined
      ? { oauthConnected: opts.oauthConnected }
      : {}),
    createdAt: install.createdAt,
    updatedAt: install.updatedAt,
    isInstalled: true,
    installId: install.id,
  });
}
