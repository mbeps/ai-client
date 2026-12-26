import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/config/env";
import * as agentSchema from "@/drizzle/schemas/agent-schema";
import * as aiModelSchema from "@/drizzle/schemas/ai-model-schema";
import * as aiProviderSchema from "@/drizzle/schemas/ai-provider-schema";
import * as authSchema from "@/drizzle/schemas/auth-schema";
import * as chatSchema from "@/drizzle/schemas/chat-schema";
import * as kbDocumentRelationSchema from "@/drizzle/schemas/kb-document-relation-schema";
import * as kbDocumentSchema from "@/drizzle/schemas/kb-document-schema";
import * as knowledgebaseSchema from "@/drizzle/schemas/knowledgebase-schema";
import * as mcpServerSchema from "@/drizzle/schemas/mcp-server-schema";
import * as projectSchema from "@/drizzle/schemas/project-schema";
import * as promptSchema from "@/drizzle/schemas/prompt-schema";
import * as shareSchema from "@/drizzle/schemas/share-schema";
import * as skillSchema from "@/drizzle/schemas/skill-schema";
import * as subagentSchema from "@/drizzle/schemas/subagent-schema";
import * as uiTemplateSchema from "@/drizzle/schemas/ui-template-schema";
import * as userMemorySchema from "@/drizzle/schemas/user-memory-schema";
import * as userSettingsSchema from "@/drizzle/schemas/user-settings-schema";
import * as workflowSchema from "@/drizzle/schemas/workflow-schema";
import { getLogger } from "@/lib/logger";

const schema = {
  ...agentSchema,
  ...aiModelSchema,
  ...aiProviderSchema,
  ...authSchema,
  ...chatSchema,
  ...kbDocumentSchema,
  ...kbDocumentRelationSchema,
  ...knowledgebaseSchema,
  ...mcpServerSchema,
  ...projectSchema,
  ...promptSchema,
  ...shareSchema,
  ...skillSchema,
  ...subagentSchema,
  ...uiTemplateSchema,
  ...userMemorySchema,
  ...userSettingsSchema,
  ...workflowSchema,
};

/**
 * Normalizes PostgreSQL connection string for pg-connection-string libpq compatibility.
 * When sslmode is require, prefer, or verify-ca and uselibpqcompat is not specified, adds uselibpqcompat=true
 * to eliminate Node.js security deprecation warnings in serverless environments.
 *
 * @param rawUrl - Database connection string
 * @returns Normalized connection string
 * @author Maruf Bepary
 */
export function normalizePostgresUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const sslmode = parsed.searchParams.get("sslmode");
    if (
      (sslmode === "require" ||
        sslmode === "prefer" ||
        sslmode === "verify-ca") &&
      !parsed.searchParams.has("uselibpqcompat")
    ) {
      parsed.searchParams.set("uselibpqcompat", "true");
      return parsed.toString();
    }
  } catch {
    // Return original string if not a parseable URL
  }
  return rawUrl;
}

const log = getLogger(["app", "db"]);

const globalForDb = globalThis as typeof globalThis & {
  __aiClientPgPool?: Pool;
};

/**
 * Creates a node-postgres connection pool with bounded size, timeouts, and error logging.
 */
function createPgPool(): Pool {
  const pool = new Pool({
    connectionString: normalizePostgresUrl(env.DATABASE_URL),
    max: env.NODE_ENV === "production" ? 20 : 10,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  pool.on("error", (err) => {
    log.error("Unexpected PostgreSQL pool error: {error}", {
      error: err instanceof Error ? err.message : String(err),
    });
  });
  return pool;
}

/**
 * Returns a HMR-safe singleton PostgreSQL pool for development mode.
 */
function getDevPgPool(): Pool {
  if (!globalForDb.__aiClientPgPool) {
    globalForDb.__aiClientPgPool = createPgPool();
  }
  return globalForDb.__aiClientPgPool;
}

const pool = env.NODE_ENV === "production" ? createPgPool() : getDevPgPool();

/**
 * Drizzle ORM database client configured with full application schema.
 * Uses an explicit node-postgres Pool with bounded size, connection/idle timeouts,
 * error listener, and dev HMR singleton caching.
 */
export const db = drizzle(pool, { schema });
