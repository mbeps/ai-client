/** Decrypted OAuth credential record for a user's MCP server connection. */
export type DecryptedMcpOAuthCredential = {
  id: string;
  userId: string;
  serverId: string;
  accessToken: string | null;
  refreshToken: string | null;
  tokenType: string | null;
  scope: string | null;
  accessTokenExpiresAt: Date | null;
  clientInformation: Record<string, unknown> | null;
  authorizationServerInfo: Record<string, unknown> | null;
  codeVerifier: string | null;
  oauthState: string | null;
  stateExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Input payload for persisting or updating encrypted MCP OAuth credentials. */
export type SaveMcpOAuthCredentialInput = {
  userId: string;
  serverId: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenType?: string | null;
  scope?: string | null;
  accessTokenExpiresAt?: Date | null;
  clientInformation?: Record<string, unknown> | null;
  authorizationServerInfo?: object | null;
  codeVerifier?: string | null;
  oauthState?: string | null;
  stateExpiresAt?: Date | null;
};
