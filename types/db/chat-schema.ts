import type { attachment } from "@/drizzle/schemas/chat-schema";

/**
 * Inferred select model for an attachment record stored in PostgreSQL.
 *
 * @author Maruf Bepary
 */
export type Attachment = typeof attachment.$inferSelect;
