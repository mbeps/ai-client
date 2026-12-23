import { z } from "zod";

/**
 * Maximum number of persistent memories a user can store and batch-delete at once.
 */
export const MAX_USER_MEMORIES = 500;

/**
 * Maximum number of recent memories retrieved into the chat system prompt and context pill.
 */
export const MEMORY_RETRIEVAL_LIMIT = 20;

/**
 * Validates memory creation payload.
 */
export const createMemorySchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Memory content cannot be empty")
    .max(2000, "Memory must be at most 2000 characters"),
  projectId: z.uuid("Invalid project ID").nullable().optional(),
});

/**
 * Validates memory update payload.
 */
export const updateMemorySchema = z.object({
  id: z.uuid("Invalid memory ID"),
  content: z
    .string()
    .trim()
    .min(1, "Memory content cannot be empty")
    .max(2000, "Memory must be at most 2000 characters"),
});

/**
 * Validates memory deletion payload for one or multiple memory IDs.
 */
export const deleteMemoriesSchema = z.object({
  ids: z
    .array(z.uuid("Invalid memory ID"))
    .min(1, "At least one memory ID is required")
    .max(
      MAX_USER_MEMORIES,
      `Cannot delete more than ${MAX_USER_MEMORIES} memories at once`,
    ),
});

/**
 * Validates internal tool input schema for save_memory tool called by AI models.
 */
export const saveMemoryToolSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Memory content cannot be empty")
    .max(2000, "Memory must be at most 2000 characters")
    .describe(
      "The concise fact, user preference, or enduring detail to remember across conversations.",
    ),
  scope: z
    .enum(["project", "global"])
    .optional()
    .describe(
      'Where to save this memory when inside a project chat: "project" (default) for project-specific facts/decisions, or "global" for personal preferences across all chats. Ignored outside a project.',
    ),
});

/**
 * Input payload shape for creating a new persistent memory item.
 *
 * @author Maruf Bepary
 */
export type CreateMemoryInput = z.infer<typeof createMemorySchema>;

/**
 * Input payload shape for updating an existing persistent memory item.
 *
 * @author Maruf Bepary
 */
export type UpdateMemoryInput = z.infer<typeof updateMemorySchema>;

/**
 * Input payload shape for batch deleting persistent memory items.
 *
 * @author Maruf Bepary
 */
export type DeleteMemoriesInput = z.infer<typeof deleteMemoriesSchema>;
