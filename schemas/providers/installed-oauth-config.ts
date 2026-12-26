import { z } from "zod";

/**
 * Validation schema for updating OAuth client credentials on an installed MCP server.
 * Set `clearOAuthClientSecret` to remove a previously stored client secret.
 *
 * @author Maruf Bepary
 */
export const installedOAuthConfigSchema = z.object({
  oauthClientId: z.string().max(512).nullable().optional(),
  oauthClientSecret: z.string().max(2048).nullable().optional(),
  clearOAuthClientSecret: z.boolean().optional(),
});
