import type { z } from "zod";
import type { installedOAuthConfigSchema } from "@/schemas/providers/installed-oauth-config";

/** OAuth configuration for an installed MCP server. */
export type InstalledServerOAuthConfig = z.infer<
  typeof installedOAuthConfigSchema
>;
