import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { isMemoryEnabledForUser } from "@/lib/memory/is-memory-enabled-for-user";
import { MEMORY_RETRIEVAL_LIMIT } from "@/schemas/memory/memory";
import type {
  RetrievedMemories,
  RetrieveRelevantMemoriesOptions,
} from "@/types/lib/memory/retrieve-relevant-memories";

/**
 * Resolves whether memory retrieval is enabled, honoring an optional pre-fetched flag or promise.
 *
 * @param userId - Authenticated user ID
 * @param preSupplied - Optional pre-computed boolean or promise for the user's memory setting
 * @returns `true` if memory retrieval is enabled
 */
async function resolveMemoryEnabled(
  userId: string,
  preSupplied?: boolean | Promise<boolean>,
): Promise<boolean> {
  if (preSupplied === undefined) {
    return isMemoryEnabledForUser(userId);
  }
  try {
    return await preSupplied;
  } catch {
    return false;
  }
}

/**
 * Queries the most recently updated user memories for either global or project scope.
 *
 * @param userId - Authenticated user ID
 * @param projectId - Target project ID, or `null` for global memories
 * @param limit - Maximum number of memories to return
 * @returns Ordered memory content strings
 */
async function queryScopedMemories(
  userId: string,
  projectId: string | null,
  limit: number,
): Promise<string[]> {
  const scopeCondition = projectId
    ? eq(userMemory.projectId, projectId)
    : isNull(userMemory.projectId);

  const rows = await db
    .select({ content: userMemory.content })
    .from(userMemory)
    .where(and(eq(userMemory.userId, userId), scopeCondition))
    .orderBy(desc(userMemory.updatedAt), desc(userMemory.id))
    .limit(limit);

  return rows.map((r) => r.content);
}

/**
 * Retrieves relevant global and optional project memories for a user during chat
 * context loading. Runs two independent indexed queries in parallel so global
 * memories never starve project memories (and vice versa).
 *
 * @param userId - ID of the user
 * @param options - Optional limit, projectId, and pre-fetched `memoryEnabled` flag
 * @returns Object with separate `global` and `project` memory content arrays
 * @author Maruf Bepary
 */
export async function retrieveRelevantMemories(
  userId: string,
  options?: RetrieveRelevantMemoriesOptions,
): Promise<RetrievedMemories> {
  const memoryEnabled = await resolveMemoryEnabled(
    userId,
    options?.memoryEnabled,
  );
  if (!memoryEnabled) {
    return { global: [], project: [] };
  }

  const limit = options?.limit ?? MEMORY_RETRIEVAL_LIMIT;
  const projectId = options?.projectId ?? null;

  if (!projectId) {
    return {
      global: await queryScopedMemories(userId, null, limit),
      project: [],
    };
  }

  const [global, project] = await Promise.all([
    queryScopedMemories(userId, null, limit),
    queryScopedMemories(userId, projectId, limit),
  ]);

  return { global, project };
}
