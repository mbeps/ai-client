import type { z } from "zod";
import type { updateSkillSchema } from "@/schemas/skill/skill";

/** Validated input for updating an existing skill definition. */
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;
