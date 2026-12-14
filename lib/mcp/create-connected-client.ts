import { createMCPClient } from "@ai-sdk/mcp";
import { MCP_SETTINGS } from "@/config/mcp";
import { AppException } from "@/lib/error/app-exception";
import { getLogger } from "@/lib/logger";
import { buildTransport } from "@/lib/mcp/build-transport";
import { withTimeout } from "@/lib/mcp/with-timeout";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

const log = getLogger(["app", "mcp", "client"]);

/**
 * Safely closes an MCP client within `MCP_CLOSE_TIMEOUT_MS`, swallowing any
 * timeout or close rejection so hanging transports cannot stall callers.
 *
 * @param client - Connected MCP client or null/undefined
 */
export async function closeMcpClientSafely(
  client?: { close?: () => Promise<void> | void } | null,
): Promise<void> {
  if (!client?.close) return;
  await withTimeout(
    Promise.resolve(client.close()),
    MCP_SETTINGS.MCP_CLOSE_TIMEOUT_MS,
    "close MCP client",
  ).catch(() => {});
}

/**
 * Creates a connected MCP client for the given server configuration.
 * Builds the appropriate transport, then creates the client with a shared timeout.
 *
 * @param server - MCP server configuration
 * @param label - Optional descriptive label used in timeout error messages. Defaults to "connect to [server.name]" if omitted.
 * @returns Connected MCP client ready for tool/resource discovery
 * @throws {Error} When connection times out or transport creation fails
 */
export async function createConnectedClient(
  server: McpServerConfig,
  label?: string,
): Promise<Awaited<ReturnType<typeof createMCPClient>>> {
  const transportRes = await buildTransport(server);
  if (!transportRes.ok) {
    throw new AppException(transportRes.error);
  }
  const transport = transportRes.value;
  const clientPromise = createMCPClient({
    transport,
    initializationOptions: {
      timeout: MCP_SETTINGS.MCP_TIMEOUT_MS,
    },
    onUncaughtError: (error) => {
      log.warn(
        "MCP client uncaught stream error on server '{serverName}': {error}",
        {
          serverName: server.name,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    },
  });

  try {
    return await withTimeout(
      clientPromise,
      MCP_SETTINGS.MCP_TIMEOUT_MS,
      label ?? `connect to ${server.name}`,
    );
  } catch (err) {
    void Promise.resolve(clientPromise)
      .then((client) => closeMcpClientSafely(client))
      .catch(() => {});
    throw err;
  }
}
