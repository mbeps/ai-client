import type { z } from "zod";
import type { updateSkillSchema } from "@/schemas/skill/skill";

export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;
