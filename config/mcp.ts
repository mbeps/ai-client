/**
 * Default timeout for MCP operations in milliseconds.
 * Used for connection, tool discovery, and prompt retrieval.
 */
const MCP_TIMEOUT_MS = 10_000;

/**
 * Maximum execution timeout for MCP tool calls in milliseconds (2 minutes).
 * Bounds remote execution to prevent hanging streams or uncooperative transports.
 */
const MCP_TOOL_CALL_TIMEOUT_MS = 120_000;

/**
 * Maximum timeout for closing an MCP client in milliseconds.
 */
const MCP_CLOSE_TIMEOUT_MS = 3_000;

/**
 * Maximum number of MCP servers (owned + installed) allowed per user.
 */
const MAX_MCP_SERVERS_PER_USER = 50;

/**
 * Maximum number of tools, resources, or prompts collected per MCP server.
 */
const MAX_MCP_ITEMS_PER_SERVER = 500;

/**
 * Maximum number of pagination pages fetched per MCP discovery call.
 */
const MAX_DISCOVERY_PAGES = 20;

/**
 * Maximum concurrent MCP server connections during global prompt discovery.
 */
const PROMPT_DISCOVERY_CONCURRENCY = 5;

/**
 * List of all MCP configurations.
 */
export const MCP_SETTINGS = {
  MCP_TIMEOUT_MS,
  MCP_TOOL_CALL_TIMEOUT_MS,
  MCP_CLOSE_TIMEOUT_MS,
  MAX_MCP_SERVERS_PER_USER,
  MAX_MCP_ITEMS_PER_SERVER,
  MAX_DISCOVERY_PAGES,
  PROMPT_DISCOVERY_CONCURRENCY,
} as const;
