import type { SUPPORTED_OAUTH_PROVIDERS } from "@/lib/auth/o-auth-providers";

/**
 * Represents supported oauth provider.
 *
 * @author Maruf Bepary
 */
export type SupportedOAuthProvider = (typeof SUPPORTED_OAUTH_PROVIDERS)[number];
