import { z } from "zod";

export const installedOAuthConfigSchema = z.object({
  oauthClientId: z.string().max(512).nullable().optional(),
  oauthClientSecret: z.string().max(2048).nullable().optional(),
  clearOAuthClientSecret: z.boolean().optional(),
});
