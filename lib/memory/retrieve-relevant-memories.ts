import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { isMemoryEnabledForUser } from "@/lib/memory/is-memory-enabled-for-user";
import { MEMORY_RETRIEVAL_LIMIT } from "@/schemas/memory/memory";
import type {
  RetrievedMemories,
  RetrieveRelevantMemoriesOptions,
} from "@/types/lib/memory/retrieve-relevant-memories";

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
