import { z } from "zod";
import { isBlockedUrlSync } from "@/lib/mcp/url-guard/is-blocked-url-sync";
import { idField, mcpHeadersJsonSchema } from "@/schemas/shared-fields";

/**
 * Authentication type supported for Model Context Protocol servers.
 */
const mcpAuthTypeSchema = z.enum(["none", "headers", "oauth"]);
export type McpAuthType = z.infer<typeof mcpAuthTypeSchema>;

/**
 * Validates MCP (Model Context Protocol) server configuration.
 * HTTP servers require URL (validated against internal/blocked hosts for security).
 * Headers optional for custom authentication (Bearer tokens, API keys, etc.).
 * isPublic flag controls whether server is shared with other users.
 * URL validated to reject localhost, 127.0.0.1, and internal addresses (10.0.0.0/8, etc.).
 * Use with createMcpServer and updateMcpServer server actions to persist tool provider configurations.
 *
 * @see {@link lib/mcp/}} for MCP server creation/update actions
 * @author Maruf Bepary
 */
const SENSITIVE_QUERY_PARAM_NAMES = new Set([
  "api_key",
  "apikey",
  "token",
  "access_token",
  "secret",
  "password",
  "passwd",
  "auth",
  "key",
  "client_secret",
  "bearer",
]);

/**
 * Checks whether a URL carries embedded userinfo or sensitive query parameters.
 */
export function hasUrlCredentials(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      return true;
    }
    for (const paramKey of parsed.searchParams.keys()) {
      if (SENSITIVE_QUERY_PARAM_NAMES.has(paramKey.toLowerCase())) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

const baseObject = z.object({
  name: z.string().min(1, "Name is required").max(100),
  url: z
    .url("Invalid URL")
    .max(1024)
    .refine((val) => !isBlockedUrlSync(val), {
      message: "URL points to a blocked or internal address",
    })
    .refine((val) => !hasUrlCredentials(val), {
      message:
        "URL must not contain embedded credentials or secret query parameters; use Headers or OAuth instead",
    }),
  authType: mcpAuthTypeSchema.default("none"),
  headers: mcpHeadersJsonSchema.or(z.literal("")).optional(),
  oauthClientId: z.string().max(512).optional(),
  oauthClientSecret: z.string().max(2048).optional(),
  oauthScope: z.string().max(1024).optional(),
  isPublic: z.boolean(),
});

/**
 * Shared base schema for MCP server configurations with auto-inference of authType.
 *
 * @author Maruf Bepary
 */
const mcpServerBaseSchema = z.preprocess((val: unknown) => {
  if (val && typeof val === "object") {
    const obj = val as { authType?: unknown; headers?: unknown };
    if (!obj.authType && obj.headers && obj.headers !== "") {
      return { ...obj, authType: "headers" };
    }
  }
  return val;
}, baseObject);

/**
 * Validates new MCP server creation.
 * Validates complete server configuration before persistence.
 * URL must be publicly accessible and not an internal address.
 *
 * @see {@link lib/mcp/}} for creation action
 * @author Maruf Bepary
 */
export const createMcpServerSchema = mcpServerBaseSchema;

/**
 * Validates MCP server updates.
 * Validates complete server configuration before persistence (does not support partial updates).
 * All fields are treated as required; full configuration must be provided.
 *
 * @see {@link lib/mcp/}} for update action
 * @author Maruf Bepary
 */
export const updateMcpServerSchema = mcpServerBaseSchema;

/**
 * Validates the full MCP server object as stored in the database and loaded in the store.
 * Includes all fields from creation plus system metadata (id, userId, enabled, timestamps).
 * enabled flag controls availability in tool selection UI (can disable without deleting).
 * Use for type-safe store hydration and API serialization.
 *
 * @author Maruf Bepary
 */
export const mcpServerSchema = z.object({
  id: idField,
  userId: z.string(),
  name: z.string(),
  url: z.string(),
  authType: mcpAuthTypeSchema.default("none"),
  headers: mcpHeadersJsonSchema.or(z.literal("")).optional(),
  oauthClientId: z.string().optional(),
  oauthClientSecret: z.string().optional(),
  oauthScope: z.string().optional(),
  oauthConnected: z.boolean().optional(),
  hasOAuthClientSecret: z.boolean().optional(),
  enabled: z.boolean(),
  alwaysOn: z.boolean().default(false),
  isPublic: z.boolean(),
  autoApprovedTools: z.array(z.string()).default([]),
  blockedTools: z.array(z.string()).default([]),
  isInstalled: z.boolean().optional(),
  installId: z.string().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

/**
 * Input payload shape for creating a new Model Context Protocol (MCP) server integration.
 *
 * @author Maruf Bepary
 */
export type CreateMcpServer = z.infer<typeof createMcpServerSchema>;

/**
 * Input payload shape for updating an existing MCP server configuration.
 *
 * @author Maruf Bepary
 */
export type UpdateMcpServer = z.infer<typeof updateMcpServerSchema>;
