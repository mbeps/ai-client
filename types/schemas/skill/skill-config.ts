import type { z } from "zod";
import type { skillModeSchema } from "@/schemas/skill/skill-config";

/**
 * Supported execution mode for agent skills: 'dynamic' (on-demand), 'none' (disabled), or 'specific' (pre-loaded).
 *
 * @author Maruf Bepary
 */
export type SkillMode = z.infer<typeof skillModeSchema>;
