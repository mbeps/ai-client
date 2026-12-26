import { and, eq, gt } from "drizzle-orm";
import { db as defaultDb } from "@/drizzle/db";
import { mcpOAuthCredential } from "@/drizzle/schemas/mcp-server-schema";
import { decryptStoredField } from "@/lib/encryption/decrypt-stored-field";
import { encrypt } from "@/lib/encryption/encrypt";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { getLogger } from "@/lib/logger";
import type {
  DecryptedMcpOAuthCredential,
  SaveMcpOAuthCredentialInput,
} from "@/types/lib/mcp/oauth/mcp-oauth-credentials";

const log = getLogger(["app", "mcp", "oauth", "credentials"]);

/** Minimal Drizzle database subset required by MCP OAuth credential helpers. */
type Database = Pick<
  typeof defaultDb,
  "select" | "insert" | "update" | "delete" | "transaction" | "query"
>;

/**
 * Parses an unencrypted JSON string or returns an already-parsed object.
 */
function parseJson<T = Record<string, unknown>>(
  val?: string | null | Record<string, unknown>,
): T | null {
  if (!val) return null;
  if (typeof val === "object") return val as T;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
}

/**
 * Decrypts an encrypted JSON column fail-closed and parses the plaintext JSON.
 */
function decryptJson<T = Record<string, unknown>>(
  val: string | null | Record<string, unknown> | undefined,
  context: string,
): T | null {
  if (!val) return null;
  if (typeof val === "object") return val as T;
  const decrypted = decryptStoredField(val, context);
  if (!decrypted) return null;
  try {
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

/** Decrypts sensitive token fields on a raw `mcp_oauth_credential` database row. */
function decryptCredentialRow(
  row: typeof mcpOAuthCredential.$inferSelect,
): DecryptedMcpOAuthCredential {
  return {
    ...row,
    accessToken: decryptStoredField(
      row.accessToken,
      `mcpOAuthCredential.${row.id}.accessToken`,
    ),
    refreshToken: decryptStoredField(
      row.refreshToken,
      `mcpOAuthCredential.${row.id}.refreshToken`,
    ),
    codeVerifier: decryptStoredField(
      row.codeVerifier,
      `mcpOAuthCredential.${row.id}.codeVerifier`,
    ),
    clientInformation: decryptJson(
      row.clientInformation,
      `mcpOAuthCredential.${row.id}.clientInformation`,
    ),
    // authorizationServerInfo is persisted as unencrypted JSON.
    authorizationServerInfo: parseJson(row.authorizationServerInfo),
  };
}

/**
 * Retrieves per-user OAuth credentials for a specific MCP server.
 * Decrypts accessToken, refreshToken, codeVerifier, and clientInformation at rest.
 *
 * @param db - Drizzle database instance
 * @param param1 - Object containing userId and serverId
 * @returns Decrypted credential object or null if not found
 */
export async function getMcpOAuthCredential(
  db: Database = defaultDb,
  { userId, serverId }: { userId: string; serverId: string },
): Promise<DecryptedMcpOAuthCredential | null> {
  const row = await db.query.mcpOAuthCredential.findFirst({
    where: and(
      eq(mcpOAuthCredential.userId, userId),
      eq(mcpOAuthCredential.serverId, serverId),
    ),
  });

  if (!row) return null;

  return decryptCredentialRow(row);
}

/**
 * Atomically claims and clears an active, non-expired OAuth state parameter
 * so concurrent or replayed callbacks with the same state cannot succeed.
 *
 * @param db - Drizzle database instance
 * @param state - OAuth state string from callback
 * @returns Claimed decrypted credential row or null if not found/expired/already claimed
 */
export async function claimMcpOAuthCredentialByState(
  db: Database = defaultDb,
  state: string,
  userId: string,
): Promise<DecryptedMcpOAuthCredential | null> {
  const now = new Date();
  const [row] = await db
    .update(mcpOAuthCredential)
    .set({
      oauthState: null,
      stateExpiresAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(mcpOAuthCredential.oauthState, state),
        gt(mcpOAuthCredential.stateExpiresAt, now),
        eq(mcpOAuthCredential.userId, userId),
      ),
    )
    .returning();

  if (!row) return null;

  return decryptCredentialRow(row);
}

/**
 * Upserts per-user OAuth credentials. Encrypts sensitive fields (tokens, codeVerifier, clientInformation).
 *
 * @param db - Drizzle database instance
 * @param input - Credential fields to save
 */
export async function saveMcpOAuthCredential(
  db: Database = defaultDb,
  input: SaveMcpOAuthCredentialInput,
): Promise<void> {
  const valuesToInsert: typeof mcpOAuthCredential.$inferInsert = {
    id: crypto.randomUUID(),
    userId: input.userId,
    serverId: input.serverId,
    updatedAt: new Date(),
  };

  const setUpdate: Partial<typeof mcpOAuthCredential.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.accessToken !== undefined) {
    const enc = input.accessToken ? encrypt(input.accessToken) : null;
    valuesToInsert.accessToken = enc;
    setUpdate.accessToken = enc;
  }
  if (input.refreshToken !== undefined) {
    const enc = input.refreshToken ? encrypt(input.refreshToken) : null;
    valuesToInsert.refreshToken = enc;
    setUpdate.refreshToken = enc;
  }
  if (input.tokenType !== undefined) {
    valuesToInsert.tokenType = input.tokenType;
    setUpdate.tokenType = input.tokenType;
  }
  if (input.scope !== undefined) {
    valuesToInsert.scope = input.scope;
    setUpdate.scope = input.scope;
  }
  if (input.accessTokenExpiresAt !== undefined) {
    valuesToInsert.accessTokenExpiresAt = input.accessTokenExpiresAt;
    setUpdate.accessTokenExpiresAt = input.accessTokenExpiresAt;
  }
  if (input.clientInformation !== undefined) {
    const enc = input.clientInformation
      ? encrypt(JSON.stringify(input.clientInformation))
      : null;
    valuesToInsert.clientInformation = enc;
    setUpdate.clientInformation = enc;
  }
  if (input.authorizationServerInfo !== undefined) {
    const jsonStr = input.authorizationServerInfo
      ? JSON.stringify(input.authorizationServerInfo)
      : null;
    valuesToInsert.authorizationServerInfo = jsonStr;
    setUpdate.authorizationServerInfo = jsonStr;
  }
  if (input.codeVerifier !== undefined) {
    const enc = input.codeVerifier ? encrypt(input.codeVerifier) : null;
    valuesToInsert.codeVerifier = enc;
    setUpdate.codeVerifier = enc;
  }
  if (input.oauthState !== undefined) {
    valuesToInsert.oauthState = input.oauthState;
    setUpdate.oauthState = input.oauthState;
  }
  if (input.stateExpiresAt !== undefined) {
    valuesToInsert.stateExpiresAt = input.stateExpiresAt;
    setUpdate.stateExpiresAt = input.stateExpiresAt;
  }

  await db
    .insert(mcpOAuthCredential)
    .values(valuesToInsert)
    .onConflictDoUpdate({
      target: [mcpOAuthCredential.userId, mcpOAuthCredential.serverId],
      set: setUpdate,
    });
}

/**
 * Deletes per-user OAuth credentials for a server.
 *
 * @param db - Drizzle database instance
 * @param param1 - Object containing userId and serverId
 */
export async function deleteMcpOAuthCredential(
  db: Database = defaultDb,
  { userId, serverId }: { userId: string; serverId: string },
): Promise<void> {
  await db
    .delete(mcpOAuthCredential)
    .where(
      and(
        eq(mcpOAuthCredential.userId, userId),
        eq(mcpOAuthCredential.serverId, serverId),
      ),
    );
}

/**
 * Atomically invalidates stored OAuth tokens under a row lock (`FOR UPDATE`),
 * comparing against the expected token generation when provided so concurrent
 * token refreshes are never clobbered.
 *
 * @param db - Drizzle database instance
 * @param params - User, server, and optional expected token values
 */
export async function invalidateMcpOAuthTokensIfMatching(
  db: Database = defaultDb,
  params: {
    userId: string;
    serverId: string;
    expectedAccessToken?: string;
    expectedRefreshToken?: string;
  },
): Promise<void> {
  const { userId, serverId, expectedAccessToken, expectedRefreshToken } =
    params;

  await db.transaction(async (tx: Database) => {
    const [row] = await tx
      .select()
      .from(mcpOAuthCredential)
      .where(
        and(
          eq(mcpOAuthCredential.userId, userId),
          eq(mcpOAuthCredential.serverId, serverId),
        ),
      )
      .for("update");

    if (!row) return;

    if (
      expectedAccessToken !== undefined ||
      expectedRefreshToken !== undefined
    ) {
      try {
        const currentAccess = decryptStoredField(
          row.accessToken,
          `mcpOAuthCredential.${row.id}.accessToken`,
        );
        const currentRefresh = decryptStoredField(
          row.refreshToken,
          `mcpOAuthCredential.${row.id}.refreshToken`,
        );
        if (
          expectedAccessToken !== undefined &&
          currentAccess !== expectedAccessToken
        ) {
          return;
        }
        if (
          expectedRefreshToken !== undefined &&
          currentRefresh !== expectedRefreshToken
        ) {
          return;
        }
      } catch (err) {
        if (!(err instanceof ProviderKeyCorruptedError)) {
          throw err;
        }
        // Unreadable ciphertext can never be matched or refreshed; proceed to clear it.
        log.warn(
          "Clearing corrupted MCP OAuth tokens for user {userId} server {serverId}",
          { userId, serverId },
        );
      }
    }

    await tx
      .update(mcpOAuthCredential)
      .set({
        accessToken: null,
        refreshToken: null,
        accessTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(mcpOAuthCredential.userId, userId),
          eq(mcpOAuthCredential.serverId, serverId),
        ),
      );
  });
}
