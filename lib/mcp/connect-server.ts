import type { ToolSet } from "ai";
import { MCP_SETTINGS } from "@/config/mcp";
import { getLogger } from "@/lib/logger";
import type { McpConnection } from "@/types/mcp/mcp-connection";

const log = getLogger(["app", "mcp", "connect"]);

import { cleanToolSchema } from "@/lib/mcp/clean-tool-schema";
import {
  closeMcpClientSafely,
  createConnectedClient,
} from "@/lib/mcp/create-connected-client";
import { withTimeout } from "@/lib/mcp/with-timeout";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

type ConnectedClient = Awaited<ReturnType<typeof createConnectedClient>>;
type ListedTool = Awaited<
  ReturnType<ConnectedClient["listTools"]>
>["tools"][number];

async function collectBoundedTools(
  client: ConnectedClient,
  serverName: string,
): Promise<ListedTool[]> {
  const collected: ListedTool[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  let page = 0;

  do {
    if (cursor) {
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
    }
    if (++page > MCP_SETTINGS.MAX_DISCOVERY_PAGES) break;

    const result = await withTimeout(
      client.listTools({
        params: cursor ? { cursor } : undefined,
      }),
      MCP_SETTINGS.MCP_TIMEOUT_MS,
      `list tools from ${serverName}`,
    );

    const remaining = MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER - collected.length;
    collected.push(...result.tools.slice(0, remaining));
    if (collected.length >= MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER) break;

    cursor = result.nextCursor;
  } while (cursor);

  return collected;
}

/**
 * Connects to a single MCP server and retrieves its tools.
 * Manages its own lifecycle — the returned connection stays open until the
 * caller invokes the `close` function. This is intentionally independent of
 * `withMcpServer` (which auto-closes the client after the callback).
 *
 * @param server - MCP server configuration
 * @returns Active connection object with tools and cleanup function
 * @throws {Error} When connection or tool discovery times out
 */
export async function connectServer(
  server: McpServerConfig,
): Promise<McpConnection> {
  const client = await createConnectedClient(server);

  try {
    const listedTools = await collectBoundedTools(client, server.name);
    const rawTools = client.toolsFromDefinitions({ tools: listedTools });

    const boundedTools: ToolSet = {};
    for (const [toolName, rawToolDef] of Object.entries(rawTools)) {
      const toolDef = cleanToolSchema(rawToolDef) as ToolSet[string] & {
        execute?: (
          args: unknown,
          options?: { abortSignal?: AbortSignal },
        ) => unknown;
      };
      if (typeof toolDef?.execute === "function") {
        const originalExecute = toolDef.execute.bind(toolDef);
        boundedTools[toolName] = {
          ...toolDef,
          execute: (async (
            args: unknown,
            options?: { abortSignal?: AbortSignal },
          ) => {
            const timeoutSignal = AbortSignal.timeout(
              MCP_SETTINGS.MCP_TOOL_CALL_TIMEOUT_MS,
            );
            const parentSignal = options?.abortSignal;
            const combinedSignal = parentSignal
              ? AbortSignal.any([parentSignal, timeoutSignal])
              : timeoutSignal;

            const executionResult = originalExecute(args, {
              ...options,
              abortSignal: combinedSignal,
            });

            if (
              executionResult != null &&
              typeof (executionResult as AsyncIterable<unknown>)[
                Symbol.asyncIterator
              ] === "function"
            ) {
              return executionResult;
            }

            return withTimeout(
              Promise.resolve(executionResult),
              MCP_SETTINGS.MCP_TOOL_CALL_TIMEOUT_MS,
              `call tool "${toolName}" on "${server.name}"`,
            );
          }) as ToolSet[string]["execute"],
        };
      } else {
        boundedTools[toolName] = toolDef;
      }
    }

    log.info(
      "Connected to MCP server '{serverName}' (toolCount: {toolCount})",
      {
        serverId: server.id,
        serverName: server.name,
        toolCount: Object.keys(boundedTools).length,
      },
    );

    return {
      serverId: server.id,
      serverName: server.name,
      tools: boundedTools,
      close: () => closeMcpClientSafely(client),
    };
  } catch (error) {
    // Connection or tool discovery failed — close client before throwing
    await closeMcpClientSafely(client);
    throw error;
  }
}
