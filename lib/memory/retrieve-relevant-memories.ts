import { desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { isMemoryEnabledForUser } from "@/lib/memory/is-memory-enabled-for-user";
import { MEMORY_RETRIEVAL_LIMIT } from "@/schemas/memory/memory";

/**
 * Options for retrieving user memories.
 *
 * @author Maruf Bepary
 */
export interface RetrieveRelevantMemoriesOptions {
  /** Maximum memories to return (default: 20). */
  limit?: number;
  /** Pre-resolved or concurrent memory-enabled flag to avoid duplicate settings queries. */
  memoryEnabled?: boolean | Promise<boolean>;
}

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
 * Retrieves relevant memories for a user during chat context loading.
 * Queries PostgreSQL directly ordered by most recent update.
 *
 * @param userId - ID of the user
 * @param options - Optional limit and pre-fetched `memoryEnabled` flag
 * @returns Array of memory content strings
 * @author Maruf Bepary
 */
export async function retrieveRelevantMemories(
  userId: string,
  options?: RetrieveRelevantMemoriesOptions,
): Promise<string[]> {
  const memoryEnabled = await resolveMemoryEnabled(
    userId,
    options?.memoryEnabled,
  );
  if (!memoryEnabled) {
    return [];
  }

  const limit = options?.limit ?? MEMORY_RETRIEVAL_LIMIT;

  const rows = await db
    .select({ content: userMemory.content })
    .from(userMemory)
    .where(eq(userMemory.userId, userId))
    .orderBy(desc(userMemory.updatedAt), desc(userMemory.id))
    .limit(limit);

  return rows.map((r) => r.content);
}
