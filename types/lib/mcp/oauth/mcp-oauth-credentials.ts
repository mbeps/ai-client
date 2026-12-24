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
