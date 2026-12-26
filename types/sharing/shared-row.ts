import type { agent } from "@/drizzle/schemas/agent-schema";
import type { chat } from "@/drizzle/schemas/chat-schema";
import type { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import type { project } from "@/drizzle/schemas/project-schema";
import type { prompt } from "@/drizzle/schemas/prompt-schema";
import type { skill } from "@/drizzle/schemas/skill-schema";
import type { workflow } from "@/drizzle/schemas/workflow-schema";
import type { SharedAccess } from "@/types/sharing/shared-access";

/** Maps each shareable resource kind to its inferred Drizzle row type. */
export interface ResourceEntityMap {
  chat: typeof chat.$inferSelect;
  project: typeof project.$inferSelect;
  agent: typeof agent.$inferSelect;
  knowledgebase: typeof knowledgebase.$inferSelect;
  workflow: typeof workflow.$inferSelect;
  prompt: typeof prompt.$inferSelect;
  skill: typeof skill.$inferSelect;
}

/** A resource shared with the caller, paired with the caller's access. */
export interface SharedRow<T = Record<string, unknown> & { userId: string }> {
  entity: T;
  access: SharedAccess;
}
