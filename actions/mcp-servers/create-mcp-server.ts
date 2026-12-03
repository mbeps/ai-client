"use server";

import { mcpServer } from "@/drizzle/schemas/mcp-server-schema";
import { createEntityFactory } from "@/lib/factories/create-entity-factory";
import { buildServerConfig } from "@/lib/mcp/build-server-config";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import {
  type CreateMcpServer,
  createMcpServerSchema,
} from "@/schemas/providers/mcp-server";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";

/**
 * Creates a new MCP server configuration for the authenticated user.
 * Supports HTTP (URL-based) server types.
 * Validates all configuration fields.
 *
 * @param data - Server configuration object validated against createMcpServerSchema (name, url required).
 * @returns The newly created MCP server row with all fields populated.
 * @throws Error if session is not authenticated (requireSession call fails).
 * @throws ZodError if data fails schema validation (missing required fields, malformed URL).
 * @throws Error if database insertion fails due to constraints or connection issues.
 */
export const createMcpServer = createEntityFactory<
  CreateMcpServer,
  McpServerRow
>({
  table: mcpServer,
  schema: createMcpServerSchema,
  mapValues: (validated, userId) => ({
    ...buildServerConfig(validated),
    userId,
  }),
  transformResult: redactMcpServerRow,
});
