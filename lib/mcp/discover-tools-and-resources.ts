import { MCP_SETTINGS } from "@/config/mcp";
import { getLogger } from "@/lib/logger";
import { withTimeout } from "@/lib/mcp/with-timeout";

const log = getLogger(["app", "mcp", "discover"]);

import { withMcpServer } from "@/lib/mcp/with-mcp-server";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { DiscoveredResource } from "@/types/mcp/discovered-resource";
import type { DiscoveredTool } from "@/types/mcp/discovered-tool";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

type McpDiscoveryClient = Parameters<Parameters<typeof withMcpServer>[1]>[0];
interface RawMcpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}
interface RawMcpResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}
interface RawMcpResourceTemplate {
  uriTemplate: string;
  name: string;
  description?: string;
  mimeType?: string;
}
interface RawMcpPrompt {
  name: string;
  description?: string;
  arguments?: Array<{
    name: string;
    description?: string;
    required?: boolean;
  }>;
}

/**
 * Checks if an error from the MCP client indicates an unsupported capability or missing method.
 *
 * @param err - Target err
 * @param capabilityPhrase - Target capability phrase
 * @returns The resolved result
 * @author Maruf Bepary
 */
function isUnsupportedMcpCapabilityError(
  err: unknown,
  capabilityPhrase: string,
): boolean {
  const message = (err as { message?: string })?.message;
  return (
    typeof message === "string" &&
    (message.includes(`Server does not support ${capabilityPhrase}`) ||
      message.includes("Method not found"))
  );
}

/**
 * Extracts a readable error string from any error value.
 *
 * @param err - Target err
 * @returns The resolved result
 * @author Maruf Bepary
 */
function getErrorMessage(err: unknown): string {
  return (err as { message?: string })?.message ?? String(err);
}

/**
 * Maps a raw tool object into DiscoveredTool.
 *
 * @param tool - Target tool
 * @returns The resolved result
 * @author Maruf Bepary
 */
function mapTool(tool: RawMcpTool): DiscoveredTool {
  return {
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: tool.inputSchema as Record<string, unknown>,
  };
}

/**
 * Maps a raw resource object into DiscoveredResource.
 *
 * @param res - HTTP response
 * @returns The resolved result
 * @author Maruf Bepary
 */
function mapResource(res: RawMcpResource): DiscoveredResource {
  return {
    uri: res.uri,
    name: res.name,
    description: res.description ?? "",
    mimeType: res.mimeType,
  };
}

/**
 * Maps a raw resource template object into DiscoveredResource.
 *
 * @param tmpl - Target tmpl
 * @returns The resolved result
 * @author Maruf Bepary
 */
function mapResourceTemplate(tmpl: RawMcpResourceTemplate): DiscoveredResource {
  return {
    uri: tmpl.uriTemplate,
    name: tmpl.name,
    description: tmpl.description ?? "Resource Template",
    mimeType: tmpl.mimeType,
  };
}

/**
 * Maps a raw prompt object into DiscoveredPrompt.
 *
 * @param prompt - Target prompt
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
function mapPrompt(
  prompt: RawMcpPrompt,
  server: McpServerConfig,
): DiscoveredPrompt {
  return {
    name: prompt.name,
    description: prompt.description ?? "",
    arguments: prompt.arguments?.map((arg) => ({
      name: arg.name,
      description: arg.description ?? "",
      required: arg.required ?? false,
    })),
    serverId: server.id,
    serverName: server.name,
  };
}

/**
 * Fetches all tools exposed by an MCP server, handling pagination.
 *
 * @param client - Target client
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
/**
 * Collects paginated MCP discovery results up to `MAX_DISCOVERY_PAGES` and
 * `MAX_MCP_ITEMS_PER_SERVER`, breaking on repeated cursors.
 */
async function collectPaginated<TRaw, TMapped>(
  fetchPage: (
    cursor?: string,
  ) => Promise<{ items: TRaw[]; nextCursor?: string }>,
  mapItem: (item: TRaw) => TMapped,
): Promise<TMapped[]> {
  const collected: TMapped[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  let page = 0;

  do {
    if (cursor) {
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
    }
    if (++page > MCP_SETTINGS.MAX_DISCOVERY_PAGES) break;

    const { items, nextCursor } = await fetchPage(cursor);
    const remaining = MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER - collected.length;

    for (const item of items.slice(0, remaining)) {
      collected.push(mapItem(item));
    }
    if (collected.length >= MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER) break;

    cursor = nextCursor;
  } while (cursor);

  return collected;
}

async function discoverServerTools(
  client: McpDiscoveryClient,
  server: McpServerConfig,
): Promise<DiscoveredTool[]> {
  try {
    return await collectPaginated(async (cursor) => {
      const result = (await withTimeout(
        client.listTools({
          params: cursor ? { cursor } : undefined,
        }),
        MCP_SETTINGS.MCP_TIMEOUT_MS,
        `discoverTools listTools: ${server.name}`,
      )) as { tools: RawMcpTool[]; nextCursor?: string };
      return { items: result.tools, nextCursor: result.nextCursor };
    }, mapTool);
  } catch (e: unknown) {
    if (!isUnsupportedMcpCapabilityError(e, "tools")) {
      log.error("Failed to list tools for server {serverName}: {error}", {
        serverName: server.name,
        serverId: server.id,
        error: getErrorMessage(e),
      });
    }
    return [];
  }
}

/**
 * Fetches direct resources exposed by an MCP server, handling pagination.
 *
 * @param client - Target client
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
async function fetchDirectResources(
  client: McpDiscoveryClient,
  server: McpServerConfig,
): Promise<DiscoveredResource[]> {
  try {
    return await collectPaginated(async (cursor) => {
      const result = (await withTimeout(
        client.listResources({
          params: cursor ? { cursor } : undefined,
        }),
        MCP_SETTINGS.MCP_TIMEOUT_MS,
        `discoverTools listResources: ${server.name}`,
      )) as { resources?: RawMcpResource[]; nextCursor?: string };
      return { items: result.resources ?? [], nextCursor: result.nextCursor };
    }, mapResource);
  } catch (e: unknown) {
    if (!isUnsupportedMcpCapabilityError(e, "resources")) {
      log.error("Failed to list resources for server {serverName}: {error}", {
        serverName: server.name,
        serverId: server.id,
        error: getErrorMessage(e),
      });
    }
    return [];
  }
}

/**
 * Fetches resource templates exposed by an MCP server.
 *
 * @param client - Target client
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
async function fetchResourceTemplates(
  client: McpDiscoveryClient,
  server: McpServerConfig,
): Promise<DiscoveredResource[]> {
  const templates: DiscoveredResource[] = [];
  try {
    const templateResult = (await withTimeout(
      client.listResourceTemplates(),
      MCP_SETTINGS.MCP_TIMEOUT_MS,
      `discoverTools listResourceTemplates: ${server.name}`,
    )) as { resourceTemplates?: RawMcpResourceTemplate[] };

    if (templateResult.resourceTemplates) {
      for (const tmpl of templateResult.resourceTemplates) {
        templates.push(mapResourceTemplate(tmpl));
      }
    }
  } catch (e: unknown) {
    if (!isUnsupportedMcpCapabilityError(e, "resources")) {
      log.error(
        "Failed to list resource templates for server {serverName}: {error}",
        {
          serverName: server.name,
          serverId: server.id,
          error: getErrorMessage(e),
        },
      );
    }
  }
  return templates;
}

/**
 * Fetches all resources (direct and templates) from an MCP server sequentially.
 *
 * @param client - Target client
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
async function discoverServerResources(
  client: McpDiscoveryClient,
  server: McpServerConfig,
): Promise<DiscoveredResource[]> {
  const [directResources, resourceTemplates] = await Promise.all([
    fetchDirectResources(client, server),
    fetchResourceTemplates(client, server),
  ]);
  return [...directResources, ...resourceTemplates].slice(
    0,
    MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER,
  );
}

/**
 * Fetches prompts exposed by an MCP server, handling pagination.
 *
 * @param client - Target client
 * @param server - Target server
 * @returns The resolved result
 * @author Maruf Bepary
 */
async function discoverServerPrompts(
  client: McpDiscoveryClient,
  server: McpServerConfig,
): Promise<DiscoveredPrompt[]> {
  try {
    return await collectPaginated(
      async (cursor) => {
        const result = (await withTimeout(
          client.listPrompts({
            params: cursor ? { cursor } : undefined,
          }),
          MCP_SETTINGS.MCP_TIMEOUT_MS,
          `discoverTools listPrompts: ${server.name}`,
        )) as { prompts?: RawMcpPrompt[]; nextCursor?: string };
        return { items: result.prompts ?? [], nextCursor: result.nextCursor };
      },
      (prompt) => mapPrompt(prompt, server),
    );
  } catch (e: unknown) {
    if (!isUnsupportedMcpCapabilityError(e, "prompts")) {
      log.error("Failed to list prompts for server {serverName}: {error}", {
        serverName: server.name,
        serverId: server.id,
        error: getErrorMessage(e),
      });
    }
    return [];
  }
}

/**
 * Discovers only prompts exposed by an MCP server without listing tools or resources.
 *
 * @param server - MCP server configuration with connection details
 * @returns Array of discovered prompts
 */
export async function discoverServerPromptsOnly(
  server: McpServerConfig,
): Promise<DiscoveredPrompt[]> {
  return withMcpServer(server, (client) =>
    discoverServerPrompts(client, server),
  );
}

/**
 * Discovers all tools, resources, and prompts available from an MCP server.
 * Uses the withMcpServer resilience wrapper.
 * All operations use 10-second timeouts to prevent hanging.
 *
 * @param server - MCP server configuration with connection details
 * @returns Object containing arrays of discovered tools, resources, and prompts, or empty
 * arrays if discovery fails
 */
export async function discoverToolsAndResources(
  server: McpServerConfig,
): Promise<{
  tools: DiscoveredTool[];
  resources: DiscoveredResource[];
  prompts: DiscoveredPrompt[];
}> {
  return withMcpServer(server, async (client) => {
    const [tools, resources, prompts] = await Promise.all([
      discoverServerTools(client, server),
      discoverServerResources(client, server),
      discoverServerPrompts(client, server),
    ]);

    log.info(
      "Discovered {toolCount} tools, {resourceCount} resources, and {promptCount} prompts for server '{serverName}'",
      {
        serverName: server.name,
        serverId: server.id,
        toolCount: tools.length,
        resourceCount: resources.length,
        promptCount: prompts.length,
      },
    );

    return { tools, resources, prompts };
  });
}
