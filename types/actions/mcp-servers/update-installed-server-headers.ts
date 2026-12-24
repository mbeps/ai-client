import type { z } from "zod";
import type { installedOAuthConfigSchema } from "@/schemas/providers/installed-oauth-config";

export type InstalledServerOAuthConfig = z.infer<
  typeof installedOAuthConfigSchema
>;
