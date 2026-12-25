import type { InferSelectModel } from "drizzle-orm";
import type { project } from "@/drizzle/schemas/project-schema";
import type { TimedResource } from "@/types/shared/resource";
import type { SharedAccess } from "@/types/sharing/shared-access";

/**
 * Database representation of a user project (chat group with shared system prompt) from the Drizzle schema.
 * Global prompt prepends to AI calls for chats scoped to this project.
 *
 * @see {@link types/project/project.ts} for enriched Project type
 * @see {@link types/chat/chat-row.ts} for chats in this project
 * @author Maruf Bepary
 */
export type ProjectRow = InferSelectModel<typeof project> &
  TimedResource & {
    access?: SharedAccess;
  };
