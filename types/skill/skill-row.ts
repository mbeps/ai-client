import type { InferSelectModel } from "drizzle-orm";
import type { skill } from "@/drizzle/schemas/skill-schema";
import type { TimedResource } from "@/types/shared/resource";
import type { SharedAccess } from "@/types/sharing/shared-access";

/**
 * Database row representation of an Agent Skill from the Drizzle schema.
 *
 * @see {@link types/skill/skill.ts} for enriched Skill type
 * @author Maruf Bepary
 */
export type SkillRow = InferSelectModel<typeof skill> &
  TimedResource & {
    access?: SharedAccess;
  };
